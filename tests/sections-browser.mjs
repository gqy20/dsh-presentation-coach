import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import assert from 'node:assert/strict'
const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {useState,useRef} from 'react'
import {PageOutline} from './src/studio/PageOutline'
import {blank,numbers} from './src/studio/model'
function App(){
  const [deck,set]=useState({name:'分节',theme:'jade',pages:['甲','乙','丙','丁'].map((title,i)=>({...blank(title),id:'p'+i,...(!i&&{sectionName:'开场'})}))})
  const [active,go]=useState('p1')
  return <PageOutline outline={useRef(null)} deck={deck} sections={numbers(deck)} results={deck.pages.map(()=>({pending:false}))} visible={new Set()} active={active} onSelect={go} projectId="demo" onCommit={pages=>set({...deck,pages})}/>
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
  p.on('pageerror',e=>console.log(e.message))
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"><div class="draft-native"><nav class="draft-nav" style="width:180px"></nav></div></div></div>'}))
  await p.goto('http://localhost/')
  for(const file of ['studio','sections'])await p.addStyleTag({path:`src/studio/${file}.css`})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const action=name=>p.getByRole('button',{name,exact:true})
  await action('管理分节 · 开场').click()
  await action('从第 2 页新建节').click()
  await action('管理分节 · 乙').click()
  await p.getByLabel('节名',{exact:true}).fill('研究背景')
  await action('保存节名').click()
  const first=action('开场（1 页）'),second=action('研究背景（3 页）')
  await first.click()
  assert.equal(await p.locator('button[data-index]:visible').count(),3)
  await second.press('Alt+ArrowUp')
  assert.deepEqual(await p.locator('.draft-section strong').allTextContents(),['研究背景','开场'])
  assert.equal(await p.locator('button[data-index]:visible').count(),3)
  await second.dragTo(first)
  assert.deepEqual(await p.locator('.draft-section strong').allTextContents(),['开场','研究背景'])
  await first.press('ArrowRight')
  assert.equal(await p.locator('button[data-index]:visible').count(),4)
  assert.ok(await p.locator('.draft-pages').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await p.locator('.draft-nav').evaluate(el=>el.style.width='130px')
  assert.ok(await p.locator('.draft-section strong').first().evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  if(process.argv[2])await p.locator('.draft-nav').screenshot({path:process.argv[2]})
  console.log('分节菜单、改名、计数、折叠、键盘排序、整节拖放与窄栏宽度通过')
}finally{await browser.close()}
