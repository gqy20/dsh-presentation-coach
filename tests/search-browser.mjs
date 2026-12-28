import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {EditorTools} from './src/studio/EditorTools'
const p={id:'p',title:'楚门',layout:'points',seconds:60,body:'',source:'',notes:'',canvas:{mode:'free',
  items:['title','lock'].map((id,i)=>({kind:'text',id,x:20,y:20+i*80,w:500,h:70,color:'FFFFFF',size:26,text:'楚门',locked:i===1}))}}
function App(){
  const [deck,set]=useState({theme:'jade',name:'搜索测试',pages:[p,{...p,id:'q',canvas:undefined,title:'测试',notes:'楚门'}]})
  return <EditorTools mode='search' deck={deck} id='q' commit={pages=>{const next={...deck,pages};set(next);return next}}
    close={()=>window.closedDialog=true} go={(id,hit)=>window.selectedHit=hit}/>
}
createRoot(document.querySelector('.draft-studio')).render(<App/>)`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'stub',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:'export const IconSettingsOutlineRegular=()=>null'}))
}}],jsx:'automatic',bundle:true,write:false,format:'iife'})

const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const t=await browser.newPage()
  t.setDefaultTimeout(3000)
  t.on('pageerror',e=>console.log(e.message))
  await t.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'}):r.abort())
  await t.goto('http://localhost/')
  for(const file of ['studio','gallery-tools','search'])await t.addStyleTag({content:readFileSync(`src/studio/${file}.css`,'utf8')})
  await t.addScriptTag({content:bundle.outputFiles[0].text})
  const query=t.getByLabel('查找文字'),hit=t.locator('.find-hit'),dlg=t.locator('dialog')
  assert.equal(await dlg.locator('header').evaluate(el=>getComputedStyle(el).borderBottomWidth),'0px')
  if(process.env.COACH_SCREENSHOTS)await dlg.screenshot({path:'.build-tmp/search-empty.png'})
  await query.fill('楚门')
  await hit.waitFor()
  assert.ok(await t.getByLabel('替换文字').isVisible())
  assert.equal(await dlg.locator('details,[aria-expanded]').count(),0)
  assert.match(await dlg.innerText(),/第 1 页/)
  await query.press('Enter')
  assert.match(await hit.innerText(),/只读/)
  await query.press('Control+Shift+f')
  assert.ok(await t.getByLabel('替换文字').evaluate(el=>el===document.activeElement))
  assert.ok(await t.getByText('替换此处').isDisabled())
  await query.press('Shift+Enter')
  await t.getByLabel('替换文字').fill('主人公')
  for(const width of [360,820]){
    await t.setViewportSize({width,height:550})
    await dlg.screenshot({path:`.build-tmp/search2-${width}.png`})
    assert.equal(await dlg.evaluate(d=>d.scrollWidth-d.clientWidth),0)
  }
  await t.getByText('替换此处').click()
  assert.match(await hit.innerText(),/只读/)
  await hit.click()
  assert.equal(await t.evaluate(()=>window.selectedHit.elementId),'text-canvas-lock')
  console.log('画布查找、键盘切换、只读保护、窄屏与元素定位通过')
}finally{await browser.close()}
