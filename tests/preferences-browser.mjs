import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {CoachSettings} from './src/workspace/settings'
import {blank} from './src/studio/model'
function App(){
  const [definition,onDefinition]=useState('deck')
  const [readOnly,onReadOnly]=useState(true)
  const [autoApply,onApply]=useState(true)
  const [feedback,onFeedback]=useState(false)
  const [draft,setDraft]=useState({name:'项目设置测试',pages:[blank('测试')],theme:'jade',design:{template:location.search.slice(1)}})
  window.state={readOnly,autoApply,feedback,draft}
  return <CoachSettings open definition={definition} onDefinition={onDefinition} project={{draft,edit:diff=>setDraft({...draft,...diff}),readOnly,onReadOnly}}
    agent={{autoApply,onApply,feedback,onFeedback}} rules=""/>
}
createRoot(document.querySelector('main')).render(<App/>)
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'ui',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({loader:'tsx',resolveDir:process.cwd(),contents:`
    export const Button=({icon,...props})=><button {...props}/>,Modal=({className,children})=><div role="dialog" className={className}>{children}</div>
    export const IconCloseOutlineRegular=()=>null, IconPlayOutlineRegular=()=>null, IconFolderOpenOutlineRegular=()=>null, IconEditOutlineRegular=()=>null, IconChecklistOutlineRegular=()=>null, IconCodeOutlineRegular=()=>null, IconMicrophoneOutlineRegular=()=>null, IconSettingsOutlineRegular=()=>null, IconClockOutlineRegular=()=>null
  `}))
}}],define:{coachBuild:'"test"',coachHookSource:'"hooks"',coachEvidenceSource:'"evidence"',coachProjectText:'"project"'},jsx:'automatic',bundle:true,write:false})
const browser=await chromium.launch({channel:'chrome'})
try{
  const p=await browser.newPage({viewport:{width:760,height:470}})
  p.setDefaultTimeout(3500)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0"><main style="height:100vh"></main>'}):r.fulfill({json:{}}))
  const open=async template=>{
    await p.goto('http://localhost/?'+template)
    for(const path of ['src/workspace/client.css','src/workspace/preferences.css'])await p.addStyleTag({path})
    await p.addScriptTag({content:bundle.outputFiles[0].text})
    await p.getByLabel('切换模板').waitFor()
  }
  const category=name=>p.getByRole('group',{name:'文稿设置分类'}).getByRole('button',{name,exact:true})
  const font=p.getByLabel('科研西文字体')
  const narrow=async()=>assert.ok(await p.locator('.coach-settings-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth))
  const shot=async name=>{if(process.env.COACH_SCREENSHOTS)await p.screenshot({path:'.build-tmp/prefs-'+name+'.png'})}
  for(const template of ['literature','progress','defense','course','general']){
    await open(template)
    assert.equal(await p.locator('details,summary').count(),0)
    assert.equal(await font.isVisible(),false)
    assert.ok(await p.getByLabel('项目设计规则').isVisible())
    await category('排版').click()
    await font.waitFor()
    await category('表格').click()
    await p.getByLabel('表格样式').waitFor()
    assert.equal(await font.isVisible(),false)
    await category('常规').click()
  }
  await shot('general')
  assert.equal(await category('封面').count(),0)
  await open('course')
  assert.equal(await font.isVisible(),false)
  await p.setViewportSize({width:340,height:600})
  await p.getByLabel('个人模板名称').fill('临时名称')
  await category('封面').click()
  await p.getByLabel('封面机构').waitFor()
  await shot('cover')
  await narrow()
  await category('常规').click()
  assert.equal(await p.getByLabel('个人模板名称').inputValue(),'临时名称')
  await narrow()
  const page=id=>p.getByLabel('设置页面').selectOption(id)
  await page('agent')
  await shot('agent')
  const radio=name=>p.getByRole('radio',{name})
  assert.ok(await radio('仅查看').isChecked())
  await radio('先确认').check()
  assert.deepEqual(await p.evaluate(()=>[state.readOnly,state.autoApply]),[false,false])
  await radio('直接保存').check()
  assert.deepEqual(await p.evaluate(()=>[state.readOnly,state.autoApply]),[false,true])
  await radio('仅查看').check()
  await p.getByRole('switch',{name:'允许反馈'}).check()
  assert.deepEqual(await p.evaluate(()=>[state.readOnly,state.autoApply,state.feedback]),[true,true,true])
  await narrow()
  await page('session')
  assert.equal(await p.locator('details,summary').count(),0)
  await p.getByRole('button',{name:'事件钩子'}).click()
  assert.equal(await p.getByRole('button',{name:'事件钩子'}).getAttribute('aria-pressed'),'true')
  await shot('rules')
  await narrow()
  assert.deepEqual(errors,[])
  console.log('文稿分类、个人模板输入保留、AI 修改方式、反馈开关和窄屏规则直达通过')
}finally{await browser.close()}
