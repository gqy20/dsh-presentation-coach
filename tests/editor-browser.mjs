import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Editor} from './src/studio/Studio'
import {blank,project} from './src/studio/model'
const initial=project({name:'浏览器测试',theme:'jade',pages:[blank('实验一'),blank('实验二')]})
createRoot(document.querySelector('.draft-studio')).render(<Editor p={initial} initial={1} list={[]}
  feedbackProps={{}} blocked={{current:false}} settings={s=>{window.draft=s.draft;return null}}
  run={async fn=>{try{await fn()}catch(e){window.testError=e.message}}} onSaved={()=>{}}/>)
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'editor-entry',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:"export const Button='button',IconSettingsOutlineRegular=()=>null"}))
  b.onLoad({filter:/[\\/]Studio\.tsx$/},({path})=>({contents:readFileSync(path,'utf8')+'\nexport {Editor}',loader:'tsx'}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage({viewport:{width:1000,height:800}})
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>console.log('page error',e.message))
  await p.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'}):r.abort())
  await p.goto('http://localhost/')
  await p.addStyleTag({content:readFileSync('src/studio/studio.css','utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const paper=p.locator('.draft-paper')
  async function key(name){await paper.focus();await p.keyboard.press(name)}
  async function titles(){return p.evaluate(()=>window.draft.pages.map(p=>p.title))}
  await key('Control+d')
  assert.deepEqual(await titles(),['实验一','实验一','实验二'])
  await key('Control+z')
  assert.equal((await titles()).length,2)
  await key('Control+Shift+z')
  assert.equal((await titles()).length,3)
  await key('Control+z')
  const outline=p.locator('.draft-pages button[data-index]')
  await outline.nth(1).dragTo(outline.first(),{targetPosition:{x:10,y:4}})
  assert.deepEqual(await titles(),['实验二','实验一'])
  await key('Control+z')
  assert.deepEqual(await titles(),['实验一','实验二'])
  await key('Control+f')
  const dialog=p.locator('.draft-batch')
  await dialog.getByLabel('查找文字').fill('实验')
  await dialog.getByLabel('替换文字').fill('结果')
  await dialog.getByText('全部替换',{exact:false}).click()
  assert.deepEqual(await titles(),['结果一','结果二'])
  await key('Control+z')
  assert.deepEqual(await titles(),['实验一','实验二'])
  await key('Control+f')
  await dialog.getByLabel('查找文字').fill('实验')
  await dialog.getByLabel('替换文字').fill('样例')
  await dialog.getByText('替换此处').click()
  assert.deepEqual(await titles(),['样例一','实验二'])
  await dialog.getByText('替换此处').click()
  assert.deepEqual(await titles(),['样例一','样例二'])
  await key('Control+z')
  await key('Control+z')
  assert.deepEqual(await titles(),['实验一','实验二'])
  await p.getByText('管理页',{exact:true}).click()
  await dialog.getByText('全选',{exact:true}).click()
  await dialog.getByText('复制',{exact:true}).click()
  assert.equal((await titles()).length,4)
  await key('Control+z')
  assert.equal((await titles()).length,2)
  const transfer=async (mode,target=paper)=>target.evaluate((node,mode)=>{
    const data=new DataTransfer()
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=4
    const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0))
    for(const name of mode==='paste'?['截图.png']:['甲.png','乙.png'])
      data.items.add(new File([bytes],name,{type:'image/png'}))
    const opts={bubbles:true,cancelable:true}
    node.dispatchEvent(mode==='paste'?new ClipboardEvent(mode,{...opts,clipboardData:data}):new DragEvent(mode,{...opts,dataTransfer:data}))
  },mode)
  await p.getByLabel('选择幻灯片',{exact:true}).selectOption({index:0})
  await transfer('paste',p.locator('.draft-name'))
  assert.ok(await p.evaluate(()=>window.draft.pages.every(s=>!s.picture)))
  await transfer('paste')
  await p.waitForFunction(()=>window.draft.pages[0].picture||window.testError)
  assert.equal(await p.evaluate(()=>window.testError),undefined)
  assert.ok(await p.evaluate(()=>!window.draft.pages[1].picture))
  await transfer('drop')
  await p.waitForFunction(()=>window.draft.pages.length===4||window.testError)
  assert.deepEqual(await titles(),['实验一','甲','乙','实验二'])
  await key('Control+z')
  assert.equal((await titles()).length,2)
  await key('Control+z')
  assert.ok(await p.evaluate(()=>window.draft.pages.every(s=>!s.picture)))
  console.log('编辑器快捷键、批量操作、查找替换、截图粘贴、拖入多图和撤销通过')
}finally{await browser.close()}
