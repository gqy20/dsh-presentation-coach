import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Editor} from './src/studio/Studio'
import {blank} from './src/studio/model'
import {createProject,getProject} from './src/studio/library'
const pages=Array.from({length:100},(_,i)=>({...blank('对照页 '+(i+1)),body:'正文',hidden:i===4,canvas:{mode:'free',background:i<3?'0C2022':'FCFBF1',items:[
  {kind:'text',id:'title',role:'title',x:64,y:40,w:1152,h:65,text:'对照页 '+(i+1),size:52,font:'Songti SC',color:i<3?'FCFBF1':'0C2022'},
  {kind:'text',id:'body',role:'body',x:64,y:i<3?208:i%2?220:480,w:1152,h:60,text:'世界状态更新',size:30,color:i<3?'FCFBF1':'0C2022'}
]}}))
async function mount(){
  const project=await createProject({name:'全稿对照测试',theme:'jade',pages})
  window.unchanged=async()=>(await getProject(project.id)).revision===project.revision
  const session={sessionId:'gallery',open(){},publish(){return ()=>{}},watch(){return ()=>{}}}
  createRoot(document.querySelector('.draft-studio')).render(<Editor p={project} initial={1} list={[]} session={session}
    feedbackProps={{}} settings={()=>null} blocked={{current:false}} onSaved={()=>{}} run={fn=>fn()}/>)
}
void mount()
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'editor-entry',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:"export const Button='button',IconSettingsOutlineRegular=()=>null"}))
  b.onLoad({filter:/[\\/]Studio\.tsx$/},({path})=>({contents:readFileSync(path,'utf8')+'\nexport {Editor}',loader:'tsx'}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage({viewport:{width:1160,height:780}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(5000)
  await p.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'}):r.abort())
  await p.goto('http://localhost/')
  await p.addStyleTag({content:readFileSync('src/studio/studio.css','utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const open=p.getByRole('button',{name:'全稿对照',exact:true}),dialog=p.getByRole('dialog',{name:'全稿对照'})
  const list=dialog.locator('.gallery-grid button'),images=dialog.locator('svg.draft-canvas')
  await open.click()
  await dialog.getByText(/共 100 页/).waitFor()
  await images.first().waitFor()
  assert.equal(await list.count(),100)
  assert.ok((await list.first().boundingBox()).height>(await images.first().boundingBox()).height)
  if(process.env.COACH_SCREENSHOTS)await dialog.screenshot({path:'.build-tmp/gallery-open.png'})
  assert.ok(await images.count()<20)
  await dialog.getByRole('button',{name:/节奏对照/}).click()
  assert.equal(await list.count(),3)
  await dialog.getByText(/相似构图/).waitFor()
  for(const width of [1160,640,360]){
    await p.setViewportSize({width,height:780})
    await images.first().waitFor()
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth))
    if(process.env.COACH_SCREENSHOTS)await dialog.screenshot({path:'.build-tmp/gallery-'+width+'.png'})
  }
  await dialog.getByRole('button',{name:/有提示/}).click()
  assert.deepEqual(await list.evaluateAll(nodes=>nodes.map(node=>node.dataset.number)),['1','2','3'])
  assert.equal(await list.filter({hasText:'背景色为#0C2022'}).count(),3)
  assert.equal(await list.filter({hasText:'标题颜色为#FCFBF1'}).count(),3)
  assert.equal(await list.filter({hasText:'相似构图'}).count(),1)
  await dialog.getByRole('button',{name:/全部/}).click()
  await list.last().scrollIntoViewIfNeeded()
  await list.last().locator('svg').waitFor()
  assert.ok(await images.count()<12)
  await list.last().click()
  await p.locator('.draft-paper svg[aria-label^="预览第 100 页"]').waitFor()
  await open.click()
  await dialog.locator('[aria-current="page"][data-number="100"] svg').waitFor()
  await p.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  assert.ok(await p.evaluate(()=>window.unchanged()))
  assert.deepEqual(errors,[])
  console.log('全稿对照：百页缩略图按需渲染、节奏上下文、筛选、窄屏、定位和只读保护通过')
}finally{await browser.close()}
