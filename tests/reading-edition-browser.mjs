import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {ReadingEdition} from './src/studio/ReadingEdition'
import {loadReading,saveReading} from './src/studio/reading-storage'
import {blank} from './src/studio/model'
const root=createRoot(document.querySelector('.draft-studio'))
const one={...blank('角色如何获得线索？'),id:'one',body:'亲自调查与听他人转述',notes:'两条记录，指向同一次停电。私人备注',effect:'fade'}
const two={...blank('小镇里的居民'),id:'two',body:'按计划行动',notes:'不可外发'}
const hidden={...blank('隐藏的讲义'),id:'secret',hidden:true,notes:'隐藏的原文'}
const original={theme:'jade',name:'小镇分享',pages:[one,hidden,two]}
const snapshot=JSON.stringify(original)
window.unchanged=()=>snapshot===JSON.stringify(original)
window.openBook=(different=false)=>root.render(<ReadingEdition projectId="sample" active={1}
 deck={different?{...original,pages:[two,{...one,notes:'换了新的讲稿'},{...blank('新的材料'),id:'new',body:'新材料'}]}:original} close={()=>root.render(null)}
 output={async (deck,format)=>{window.result={deck,format}}}/>)
window.saved=async()=>JSON.stringify([...(await loadReading('sample')).edits])
window.bump=async()=>{const record=await loadReading('sample');await saveReading('sample',record.version,record.edits)}
window.openBook()
`,loader:'tsx',resolveDir:process.cwd()},define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage({viewport:{width:1160,height:780}}),errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(5000)
  await p.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'}):r.abort())
  await p.goto('http://localhost/')
  for(const path of ['src/workspace/client.css','src/studio/studio.css','src/studio/reading-edition.css'])await p.addStyleTag({content:readFileSync(path,'utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const dialog=p.getByRole('dialog',{name:'阅读版'}),btn=name=>dialog.getByRole('button',{name,exact:true})
  const text=dialog.getByRole('textbox',{name:'阅读说明'}),send=btn('导出阅读版')
  await dialog.locator('svg').first().waitFor()
  assert.equal(await dialog.getByLabel('原页',{exact:true}).locator('option').count(),2)
  await send.click()
  const first=await p.evaluate(()=>window.result)
  assert.equal(first.deck.pages.length,2)
  assert.doesNotMatch(JSON.stringify(first),/私人备注|不可外发|隐藏的原文|fade/)
  await dialog.getByLabel('版式').selectOption('append')
  assert.ok(await send.isDisabled())
  await dialog.getByRole('textbox',{name:'阅读标题'}).fill('同一次停电，两种信息来源')
  await btn('从讲稿摘录').click()
  assert.ok(await btn('确认加入').isDisabled())
  const excerpt=dialog.getByLabel('选中允许公开的讲稿片段')
  await excerpt.focus()
  await excerpt.evaluate(n=>n.setSelectionRange(0,n.value.indexOf('私人')-1,'forward'))
  await excerpt.press('Shift+ArrowRight')
  await dialog.getByRole('button',{name:/确认加入 \d+ 字/}).click()
  assert.equal(await text.inputValue(),'两条记录，指向同一次停电。')
  await text.fill('楚门先到现场调查，五分钟后又听 Emma 说了一遍。\n两条笔记各自保留了消息来源，指向同一次停电。')
  await dialog.locator('svg').getByText(/两条笔记/).first().waitFor()
  for(const width of [1160,360]){
    await p.setViewportSize({width,height:780})
    assert.ok(await dialog.evaluate(n=>[n,...n.querySelectorAll('.read-work,.read-main,.read-controls')].every(e=>e.scrollWidth<=e.clientWidth+1)))
    if(process.env.COACH_SCREENSHOTS)await dialog.screenshot({path:'.build-tmp/reading-'+width+'.png'})
  }
  await btn('保存阅读版').click();await dialog.getByText('阅读版已保存到本机').waitFor()
  assert.doesNotMatch(await p.evaluate(()=>window.saved()),/私人备注|不可外发|隐藏的原文/)
  await dialog.getByLabel('阅读版格式').selectOption('pptx');await send.click()
  const next=await p.evaluate(()=>window.result)
  assert.equal(next.format,'pptx');assert.equal(next.deck.pages.length,3)
  assert.ok(next.deck.pages[1].canvas.items.every(n=>n.kind==='text'))
  await btn('关闭').click();await dialog.waitFor({state:'hidden'})
  await p.evaluate(()=>window.openBook(true))
  await btn('新增 1 页').waitFor()
  await btn('下一页').click();await dialog.getByText(/演讲版已更新/).waitFor()
  assert.ok(await send.isDisabled());assert.match(await text.inputValue(),/Emma/)
  await btn('已核对原稿，保留阅读版修改').click();assert.ok(await send.isEnabled())
  await btn('关闭').click();await btn('取消').click()
  await p.evaluate(()=>window.bump())
  await btn('清空本机记录').click();await btn('确认清空').click()
  await dialog.getByText(/另一窗口已修改/).waitFor()
  assert.match(await p.evaluate(()=>window.saved()),/Emma/)
  await btn('关闭').click();await btn('放弃并关闭').click();await dialog.waitFor({state:'hidden'})
  await p.evaluate(()=>window.openBook())
  await text.waitFor();await btn('清空本机记录').click();await btn('确认清空').click()
  await dialog.getByText(/本机阅读版已清空/).waitFor()
  assert.equal(await p.evaluate(()=>window.saved()),'[]')
  assert.ok(await p.evaluate(()=>window.unchanged()));assert.deepEqual(errors,[])
  console.log('阅读版：原页预览、手动摘录、原生图文、双格式回调、重排过期、并发清空与隐私隔离通过')
}finally{await browser.close()}
