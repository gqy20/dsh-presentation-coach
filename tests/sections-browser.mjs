import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import assert from 'node:assert/strict'
const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {useState,useRef} from 'react'
import {PageOutline} from './src/studio/PageOutline'
import {blank,numbers} from './src/studio/model'
function App(){
  const [deck,set]=useState({name:'分节',theme:'jade',pages:['甲','乙','丙','丁'].map((title,i)=>({...blank(title),id:'p'+i,...(!i&&{sectionName:'开场',section:'1.1'})}))})
  const [active,go]=useState('p1')
  return <><div className="draft-outline-head"><span className="draft-outline-options"/></div><PageOutline outline={useRef(null)} deck={deck} sections={numbers(deck)} results={deck.pages.map(()=>({pending:false}))} visible={new Set()} active={active} onSelect={go} projectId="demo" onCommit={(pages,_,id)=>{set({...deck,pages});if(id)go(id)}}/></>
}
createRoot(document.querySelector('.draft-nav')).render(<App/>)
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'mock-ui',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:'export const IconSettingsOutlineRegular=()=>null'}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage({viewport:{width:576,height:700}})
  p.setDefaultTimeout(3000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"><div class="draft-native"><nav class="draft-nav" style="width:180px"></nav></div></div></div>'}))
  await p.goto('http://localhost/')
  for(const file of ['studio','sections'])await p.addStyleTag({path:`src/studio/${file}.css`})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const action=name=>p.getByRole('button',{name,exact:true})
  await action('管理分节 · 开场').click()
  await action('从第 2 页新建节').click()
  await action('乙（3 页）').dblclick()
  const input=p.getByLabel('节名',{exact:true})
  await input.fill('研究背景')
  await input.press('Enter')
  const first=action('开场（1 页）'),second=action('研究背景（3 页）')
  await second.press('F2');await input.fill('取消改名');await input.press('Escape')
  await second.click({button:'right'})
  assert.equal(await action('全稿重新编号').count(),0)
  assert.equal(await action('上移整节').textContent(),'')
  assert.ok(await action('下移整节').isDisabled())
  await p.keyboard.press('Escape')
  assert.ok(await second.evaluate(el=>document.activeElement===el))
  await first.click()
  assert.equal(await p.locator('button[data-index]:visible').count(),3)
  await second.press('Alt+ArrowUp')
  assert.deepEqual(await p.locator('.draft-section strong').allTextContents(),['研究背景','开场'])
  assert.equal(await p.locator('button[data-index]:visible').count(),3)
  await second.dragTo(first)
  assert.deepEqual(await p.locator('.draft-section strong').allTextContents(),['开场','研究背景'])
  await first.press('ArrowRight')
  assert.equal(await p.locator('button[data-index]:visible').count(),4)
  const option=async label=>{await action('大纲选项').click();await action(label).click()}
  await option('全稿重新编号')
  await action('清除固定节号并重编全稿').click()
  await action('大纲选项').click()
  assert.ok(await action('全稿重新编号').isDisabled())
  await p.keyboard.press('Escape')
  await option('折叠全部')
  assert.equal(await p.locator('button[data-index]:visible').count(),0)
  await option('展开全部')
  await option('紧凑')
  assert.equal(await p.locator('.draft-pages').getAttribute('data-view'),'compact')
  await option('仅标题')
  assert.equal(await p.locator('.draft-thumbnail .draft-outline-title').count(),4)
  assert.equal(await p.evaluate(()=>localStorage.getItem('coach.outline.view')),'titles')
  await action('第 3 页 · 丙').click({button:'right'})
  await action('复制此页').click()
  await action('第 4 页 · 丙').press('Shift+F10')
  await action('删除此页').click()
  assert.equal(await p.locator('button[data-index]:visible').count(),5)
  await action('确认删除第 4 页').click()
  assert.equal(await p.locator('button[data-index]:visible').count(),4)
  await action('第 3 页 · 丙').click({button:'right'})
  if(process.argv[3])await p.locator('.draft-outline-menu').screenshot({path:process.argv[3]})
  await p.getByLabel('移动到分节').selectOption('0')
  assert.equal(await p.locator('button[aria-current=page]').getAttribute('aria-label'),'第 2 页 · 丙')
  assert.ok(await action('开场（2 页）').isVisible())
  assert.ok(await p.locator('.draft-pages').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await p.locator('.draft-nav').evaluate(el=>el.style.width='130px')
  assert.ok(await p.locator('.draft-section strong').first().evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  if(process.argv[2])await p.locator('.draft-nav').screenshot({path:process.argv[2]})
  for(const i of [1,2,3]){
    await p.locator(`button[data-index="${i}"]`).click({button:'right'})
    await action('隐藏此页').click()
  }
  await p.locator('button[data-index="0"]').click({button:'right'})
  assert.ok(await action('隐藏此页').isDisabled())
  assert.ok(await action('删除此页').isDisabled())
  await p.mouse.click(530,600)
  await p.locator('.draft-outline-menu').waitFor({state:'detached'})
  assert.deepEqual(errors,[])
  console.log('分节与页菜单、原地改名、计数、全部折叠、视图偏好、复制删除、键盘排序、整节拖放与窄栏宽度通过')
}finally{await browser.close()}
