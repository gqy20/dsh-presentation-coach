import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Editor} from './src/studio/Studio'
import {blank} from './src/studio/model'
import {createProject,getProject} from './src/studio/library'
import {layout} from './src/studio/layout'
const pages=[1,2,3].map(i=>({...blank('对照页 '+i),notes:'保留讲稿 '+i,body:'正文',canvas:{mode:'free',background:'0C2022',items:[
  {kind:'text',id:'title',role:'title',x:64,y:40,w:1152,h:65,text:'对照页 '+i,size:52,font:'Songti SC',color:'FCFBF1'},
  {kind:'text',id:'body',role:'body',x:64,y:208,w:1152,h:60,text:'正文',size:30,color:'FCFBF1'},
  {kind:'rect',id:'rule',x:64,y:575,w:1152,h:2,color:'436668'},
  {kind:'text',id:'summary',role:'summary',x:64,y:605,w:1152,h:48,text:'结论 '+i,size:36,font:'Songti SC',color:'FCFBF1',align:'left'}
]}}))
async function mount(){
  const project=await createProject({name:'统一排版测试',theme:'jade',pages})
  window.saved=()=>getProject(project.id)
  window.positions=async()=>{
    const {draft}=await window.saved()
    return draft.pages.map((page,i)=>{
      const {items}=layout(draft,i)
      const line=items.find(node=>node.id==='rect-canvas-rule'),summary=items.find(node=>node.id==='text-canvas-summary')
      return [line.y,summary.y,summary.align,page.notes]
    })
  }
  const session={sessionId:'review',open(){},publish(){return ()=>{}},watch(){return ()=>{}}}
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
  await p.addStyleTag({content:readFileSync('src/studio/gallery-tools.css','utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const open=p.getByRole('button',{name:'统一排版',exact:true}),dialog=p.getByRole('dialog',{name:'统一排版'})
  const stored=()=>p.evaluate(()=>window.positions())
  await open.click()
  await dialog.locator('svg.draft-canvas').nth(1).waitFor()
  assert.match(await dialog.locator('ul').innerText(),/626/)
  assert.equal(await dialog.locator('details').count(),0)
  assert.equal(await dialog.locator('svg.draft-canvas').count(),2)
  const prior=await stored()
  await dialog.getByLabel('结论位置与对齐').uncheck()
  assert.match(await dialog.locator('ul').innerText(),/请同时调整结论和横线/)
  await dialog.getByLabel('结论位置与对齐').check()
  await dialog.getByRole('button',{name:'清空'}).click()
  assert.equal(await dialog.getByRole('button',{name:'应用',exact:true}).isDisabled(),true)
  for(const box of await dialog.locator('fieldset input').all())await box.uncheck()
  await dialog.getByText(/请至少选择一个检查项目/).waitFor()
  assert.equal(await dialog.locator('.consistency-clean').count(),0)
  await p.keyboard.press('Escape')
  assert.deepEqual(await stored(),prior)
  await open.click()
  await dialog.getByLabel('应用到第 2 页').uncheck()
  await dialog.getByText('第 2 页 · 已排除，仅预览').waitFor()
  await dialog.locator('svg.draft-canvas').nth(1).waitFor()
  for(const width of [1160,640,360]){
    await p.setViewportSize({width,height:780})
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth))
    assert.ok(await dialog.locator('footer').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
    if(process.env.COACH_SCREENSHOTS)await dialog.screenshot({path:'.build-tmp/consistency-'+width+'.png'})
  }
  await dialog.getByRole('button',{name:'应用到 2 页'}).click()
  await p.locator('.draft-state[aria-label="已保存"]').waitFor()
  assert.deepEqual(await stored(),[[626,651,'center','保留讲稿 1'],prior[1],[626,651,'center','保留讲稿 3']])
  assert.equal(await p.evaluate(async()=>(await window.saved()).versions[0].reason),'统一排版')
  await p.getByLabel('撤销',{exact:true}).click()
  await p.locator('.draft-state[aria-label="已保存"]').waitFor()
  assert.deepEqual(await stored(),prior)
  assert.deepEqual(errors,[])
  console.log('统一排版预览、按类别核查、排除页面、窄屏、版本保存及整组撤销通过')
}finally{await browser.close()}
