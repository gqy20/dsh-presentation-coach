import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Editor} from './src/studio/Studio'
import {blank,project} from './src/studio/model'
import {canvasOf} from './src/studio/canvas'
const fixture=document.createElement('canvas')
const page={...blank('底稿标题'),body:'不应修改此处',canvas:{mode:'free',background:'142A34',items:[
  {kind:'image',id:'picture',ref:'assets/example.png',x:0,y:0,w:64,h:64},
  {kind:'rect',id:'line',x:80,y:200,w:120,h:8,color:'FF946B'},
  {kind:'text',id:'title',text:'桥断了',size:44,x:80,y:80,w:500,h:64,color:'FFFFFF'}
]}}
const linked={...blank('时序'),canvas:canvasOf({mode:'free',diagram:{kind:'sequence',title:'时序',nodes:[{id:'a',label:'甲'},{id:'b',label:'乙'},{id:'c',label:'丙'}],edges:[{from:'a',to:'b',label:'提交'}]}})}
const initial=project({name:'画布测试',theme:'jade',pages:[page,linked],assets:{'assets/example.png':{data:fixture.toDataURL(),ratio:2}}})
const root=createRoot(document.querySelector('.draft-studio'))
root.render(<Editor p={initial} initial={1} list={[]} feedbackProps={{}} blocked={{current:false}}
  settings={props=>{window.draft=props.draft;return null}}
  run={async fn=>{try{await fn()}catch(e){window.testError=e.message}}} onSaved={()=>{}}/>)
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'editor-entry',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:"export const Button='button',IconSettingsOutlineRegular=()=>null"}))
  b.onLoad({filter:/[\\/]Studio\.tsx$/},({path})=>({contents:readFileSync(path,'utf8')+'\nexport {Editor}',loader:'tsx'}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage({viewport:{width:1200,height:850}})
  p.setDefaultTimeout(4000)
  const errors=[]
  p.on('pageerror',error=>errors.push(error.message))
  await p.route('**/*',route=>route.request().isNavigationRequest()?route.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'}):route.abort())
  await p.goto('http://localhost/')
  await p.addStyleTag({content:readFileSync('src/studio/studio.css','utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const editor=p.locator('.canvas-fields')
  const title=editor.getByLabel('画布文字')
  await title.fill('谁去报信？')
  await title.blur()
  assert.equal(await p.getByLabel('页面标题').count(),0)
  assert.equal(await p.evaluate(()=>window.draft.pages[0].canvas.items[2].text),'谁去报信？')
  const surface=await p.locator('.draft-select').boundingBox()
  const pickText=()=>p.mouse.click(surface.x+170*surface.width/1280,surface.y+95*surface.height/720)
  await pickText()
  await p.getByLabel('元素文字对齐').selectOption('center')
  assert.equal(await p.evaluate(()=>window.draft.pages[0].adjustments['text-canvas-title'].align),'center')
  await pickText()
  await p.getByLabel('元素字体').fill('PingFang SC')
  await p.getByLabel('元素字体').press('Enter')
  assert.equal(await p.evaluate(()=>window.draft.pages[0].adjustments['text-canvas-title'].font),'PingFang SC')
  await editor.getByLabel('画布横坐标').fill('144')
  await editor.getByLabel('画布横坐标').press('Enter')
  await editor.getByLabel('调整画布层级').selectOption('back')
  assert.equal(await editor.getByLabel('选择画布图层').inputValue(),'text-canvas-title')
  await editor.getByRole('button',{name:'锁定'}).click()
  assert.equal(await title.isDisabled(),true)
  await editor.getByRole('button',{name:'解锁'}).click()
  assert.equal(await title.isEnabled(),true)
  await editor.getByLabel('选择画布图层').selectOption('image-canvas-picture')
  const png=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=40;c.height=80;return c.toDataURL().split(',')[1]})
  await editor.locator('input[type=file]').setInputFiles({name:'new.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  await p.waitForFunction(()=>window.testError||window.draft.pages[0].canvas.items[0].ref!=='assets/example.png')
  assert.equal(await p.evaluate(()=>window.testError),undefined)
  const page=await p.evaluate(()=>window.draft.pages[0])
  assert.equal(page.title,'底稿标题')
  assert.equal(page.body,'不应修改此处')
  assert.equal(page.adjustments['text-canvas-title'].x,144)
  assert.equal(page.layerOrder[0],'text-canvas-title')
  await p.locator('.draft-pages button[data-index]').nth(1).click()
  const object=editor.getByLabel('选择图解对象')
  await object.selectOption('node-a')
  await editor.getByLabel('图解名称').fill('UE5')
  await editor.getByLabel('图解名称').press('Enter')
  const diagram=()=>p.evaluate(()=>window.draft.pages[1].canvas.diagram)
  assert.equal((await diagram()).nodes[0].label,'UE5')
  const x=editor.getByLabel('画布横坐标'),before=Number(await x.inputValue())
  await x.fill(String(before+10));await x.press('Enter')
  assert.equal((await diagram()).nodes[0].x,before+10)
  await editor.getByRole('button',{name:'自动重排'}).click()
  assert.equal(Number(await x.inputValue()),before)
  const area=await p.locator('.draft-select').boundingBox()
  const coords=await p.evaluate(()=>window.draft.pages[1].canvas.items.find(n=>n.id==='node-a'))
  const point={x:area.x+(coords.x+26)*area.width/1280,y:area.y+(coords.y+18)*area.height/720}
  await p.mouse.click(point.x,point.y)
  await p.mouse.down()
  await p.mouse.move(point.x+20*area.width/1280,point.y,{steps:5})
  await p.mouse.up()
  await p.waitForFunction(()=>window.draft.pages[1].canvas.diagram.nodes[0].x!=null)
  const moved=await p.evaluate(()=>window.draft.pages[1].canvas.items.find(n=>n.id==='edge-0').route.points[0][0])
  assert.ok(moved>before+coords.w/2+10)
  assert.equal(moved,(await diagram()).nodes[0].x+coords.w/2)
  await object.selectOption('edge-0')
  await editor.getByLabel('图解终点').selectOption('c')
  await editor.getByLabel('图解消息类型').selectOption('reply')
  assert.deepEqual((await diagram()).edges[0],{from:'a',to:'c',label:'提交',reply:true})
  await editor.getByRole('button',{name:'解除联动'}).click()
  assert.equal(await diagram(),undefined)
  await p.locator('.draft-paper').focus();await p.keyboard.press('Control+z')
  assert.equal((await diagram()).edges[0].to,'c')
  assert.deepEqual(errors,[])
  console.log('Canvas editor: formatting, images, drag and reroute, semantic edits, reflow, detach and undo passed.')
}finally{await browser.close()}
