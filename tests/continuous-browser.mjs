import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

// Run the real host bridge and editor on opposite sides of the HTTP transport.
// The browser context has its own IndexedDB; no user project or DSH URL is used.
const host=await build({entryPoints:['src/studio/agent.ts'],platform:'node',bundle:true,write:false,format:'esm'})
const {SlideBridge}=await import('data:text/javascript;base64,'+Buffer.from(host.outputFiles[0].contents).toString('base64'))
const agent={id:'test-session',status:'running'},hooks={}
const bridge=new SlideBridge()
bridge.install({agents:{get:id=>id===agent.id?agent:undefined},on:(name,fn)=>hooks[name]=fn,tools:{register(){},guard(){}}})
async function enter(text=''){
  const message={id:crypto.randomUUID(),source:{kind:'user'},content:[{type:'text',text}]}
  hooks['agent/inbox/inserted']({agent,message})
  const {messages}=await hooks['agent/pre-step']({agent,messages:[message]},async()=>({kind:'enter',messages:[message]}))
  const ref=messages[1]?.content[0].text.match(/ref=([a-f0-9-]+)/)?.[1]
  assert.ok(ref,'The linked session should issue a reference')
  return ref
}
const execute=async(action,ref,params)=>{
  const input={action,ref,payload:JSON.stringify(params)},exec={agent,signal:AbortSignal.timeout(6000)}
  const rejected=bridge.guard({...exec,name:'ppt_studio',arguments:input})
  if(rejected)throw Error(rejected)
  return JSON.parse(await bridge.tool.execute(input,exec))
}
const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {Editor} from './src/studio/Studio'
import {blank} from './src/studio/model'
import {getProject,createProject,storeProject} from './src/studio/library'
const session={sessionId:'test-session',watch:fn=>{fn(true);return ()=>{}},publish:()=>()=>{},open(){}}
async function mount(){
  const project=sessionStorage.testProject?await getProject(sessionStorage.testProject):await createProject({name:'连续编辑',theme:'jade',pages:[{...blank('原始标题'),body:'原始正文',notes:'保留讲稿'},
    {...blank('横线与结论'),body:'正文',canvas:{mode:'free',background:'0C2022',items:[
      {kind:'text',id:'title',role:'title',text:'横线与结论',x:64,y:40,w:1152,h:65,size:52,font:'Songti SC',color:'FCFBF1'},
      {kind:'rect',id:'rule',x:64,y:575,w:1152,h:2,color:'436668'},
      {kind:'text',id:'summary',role:'summary',text:'商队被困，药却按时送到。',x:64,y:605,w:1152,h:48,size:36,font:'Songti SC',color:'FCFBF1',align:'left'}]}}]})
  sessionStorage.testProject=project.id
  sessionStorage.testAuto??=crypto.randomUUID()
  window.saved=()=>getProject(project.id)
  window.verifyGuard=async()=>{
    const before=await window.saved()
    try{await storeProject({...before,draft:{...before.draft,name:'禁止写入'}},()=>{throw Error('撤销授权')})}
    catch(e){return e.message==='撤销授权'&&(await window.saved()).revision===before.revision}
    return false
  }
  function App(){
    const [busy,setBusy]=useState(false)
    const [report,attach]=useState()
    window.attachTrial=()=>attach({studio:{project:project.id,version:'expired',pages:project.draft.pages.map(p=>p.id).reverse()},
      lines:[{id:'secret',page:2,text:'模拟原话',question:'模拟追问',begin:1000,end:4000}],visits:[{page:2,at:0},{page:1,at:5000}]})
    return <Editor p={project} report={report} initial={1} list={[]} session={session} autoApply={sessionStorage.testAuto}
      feedbackProps={{}} blocked={{current:false}} settings={props=>{window.draft=props.draft;return null}} busy={busy}
      run={async(fn,label,propagate)=>{setBusy(true);try{await fn()}catch(e){window.testError=e.message;if(propagate)throw e}finally{setBusy(false)}}} onSaved={()=>{}}/>
  }
  createRoot(document.querySelector('.draft-studio')).render(<App/>)
}
mount()
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'editor-entry',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:"export const Button='button',IconSettingsOutlineRegular=()=>null"}))
  b.onLoad({filter:/[\\/]Studio\.tsx$/},({path})=>({contents:readFileSync(path,'utf8')+'\nexport {Editor}',loader:'tsx'}))
  b.onResolve({filter:/^\.\/useStudioAgent$/},()=>({path:'cloud-stub',namespace:'mock'}))
  b.onLoad({filter:/^cloud-stub$/,namespace:'mock'},()=>({resolveDir:process.cwd(),contents:`
    import {useStudioAgent as useAgent} from './src/studio/useStudioAgent'
    window.transfers=[]
    export function useStudioAgent(state,options){
      return useAgent(state,{...options,cloud:async(action,canAccess)=>{
        if(!canAccess())throw Error('revoked')
        window.transfers.push(action)
        return JSON.stringify({connected:true,state:action==='sync'?'same':'local',account:'private'})
      }})
    }`}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage({viewport:{width:1250,height:820}})
  p.setDefaultTimeout(5000)
  const errors=[]
  p.on('pageerror',error=>errors.push(error.message))
  await p.route('**/*',async route=>{
    const request=route.request()
    if(request.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'})
    const endpoint=request.url().split('/').at(-1)
    if(!['studio-focus','studio-result'].includes(endpoint))return route.abort()
    const data=JSON.parse(request.postData())
    const json=endpoint==='studio-focus'?bridge.focus(data):{ok:bridge.commands.reply(data.sessionId,data.id,data.error,data.status,data.issue)}
    await route.fulfill({json})
  })
  async function mount(){
    await p.goto('http://localhost/')
    await p.addStyleTag({content:readFileSync('src/studio/studio.css','utf8')})
    await p.addStyleTag({path:'src/studio/design-choices.css'})
    await p.addScriptTag({content:bundle.outputFiles[0].text})
    await p.locator('.draft-binding').waitFor()
  }
  const active=p.locator('.draft-binding[data-link-state="active"]')
  await mount()
  const preferences={weight:'light',density:'low',purpose:'talk',notes:'优先展示证据图'}
  await p.evaluate(v=>{localStorage.setItem('coach.presentation.design-preferences.v1',JSON.stringify(v));window.dispatchEvent(new Event('coach-design-preferences'))},preferences)
  await p.locator('.draft-binding').click()
  await p.locator('.draft-link-action').click()
  await active.waitFor()
  const ref=await enter('同步当前项目到坚果云')
  assert.deepEqual((await execute('rules',ref)).personalDesign,preferences)
  assert.ok(!JSON.stringify(await execute('status',ref)).includes(preferences.notes))
  const read=async()=> (await execute('read',ref,{pages:[1],fields:['title','notes']}))[0]
  assert.equal((await read()).title,'原始标题')
  assert.deepEqual(await execute('cloud',ref,{action:'sync'}),{connected:true,state:'same'})
  await assert.rejects(execute('cloud',ref,{action:'sync'}),/SCOPE_DENIED/)
  assert.deepEqual(await p.evaluate(()=>window.transfers),['sync'])
  for(const title of ['第一次修改','第二次修改']){
    const result=await execute('batch',ref,{updates:[{number:1,title}]})
    assert.equal(result.state,'saved')
    assert.equal(result.undoSteps,title==='第一次修改'?1:2)
    assert.equal((await read()).title,title)
    assert.equal(await p.evaluate(async()=>(await window.saved()).draft.pages[0].title),title)
  }
  assert.equal((await execute('audit',ref,{pages:[1]})).totalIssues,0)
  assert.equal(await p.evaluate(()=>window.verifyGuard()),true)
  assert.deepEqual(await p.evaluate(async()=>(await window.saved()).versions.map(v=>v.deck.pages[0].title)),['第二次修改','第一次修改','原始标题'])
  await mount()
  await active.waitFor()
  assert.equal((await read()).title,'第二次修改')
  await p.locator('.draft-paper').focus();await p.keyboard.press('Control+z')
  await p.waitForFunction(()=>window.draft.pages[0].title==='原始标题')
  await p.locator('.draft-state[aria-label="已保存"]').waitFor()
  assert.equal(await p.evaluate(async()=>(await window.saved()).draft.pages[0].title),'原始标题')
  await active.waitFor()
  assert.equal((await read()).notes,'保留讲稿')
  await p.getByLabel('重做',{exact:true}).click()
  await p.waitForFunction(()=>window.draft.pages[0].title==='第二次修改')
  await p.locator('.draft-state[aria-label="已保存"]').waitFor()
  assert.equal(await p.evaluate(async()=>(await window.saved()).draft.pages[0].title),'第二次修改')
  await active.waitFor()
  assert.equal((await read()).title,'第二次修改')
  // The user writes notes between the Agent's last read and its next batch.
  // Rebase the independent title change but start a fresh undo group.
  await p.getByLabel('讲者备注').fill('手动新讲稿')
  await p.getByLabel('讲者备注').blur()
  await p.locator('.draft-state[aria-label="已保存"]').waitFor()
  await active.waitFor()
  const merged=await execute('batch',ref,{updates:[{number:1,title:'用户编辑之后'}]})
  assert.equal(merged.state,'saved')
  assert.equal(merged.undoSteps,1)
  assert.equal((await read()).notes,'手动新讲稿')
  await p.getByLabel('撤销',{exact:true}).click()
  await p.locator('.draft-state[aria-label="已保存"]').waitFor()
  const restored=await p.evaluate(async()=>(await window.saved()).draft.pages[0])
  assert.equal(restored.title,'第二次修改')
  assert.equal(restored.notes,'手动新讲稿')
  await active.waitFor()
  const check=async()=> (await execute('audit',ref,{pages:[2]})).consistency
  assert.deepEqual((await check()).fixablePages,[2])
  const standardize={pages:[2],categories:['summary','rule','typography']}
  const revision=await p.evaluate(async()=>(await window.saved()).revision)
  const candidate=await execute('preview',ref,{number:2,standardize})
  assert.deepEqual(candidate.checked,[2])
  assert.ok(candidate.boxes.some(b=>b[0]==='rect'&&b[2]===626))
  assert.equal(await p.evaluate(async()=>(await window.saved()).revision),revision)
  assert.deepEqual((await check()).fixablePages,[2])
  assert.ok(candidate.candidateId)
  const grid={pages:[2,1],mode:'grid',columns:2}
  assert.deepEqual((await execute('preview',ref,grid)).overview.map(row=>row.number),[2,1])
  assert.equal((await execute('preview',ref,grid)).cacheHits,2)
  await assert.rejects(execute('preview',ref,{pages:[1,1]}))
  await assert.rejects(execute('preview',ref,{pages:[1,3]}))
  assert.deepEqual((await execute('batch',ref,{commit:candidate.candidateId})).updated,[2])
  assert.deepEqual((await execute('preview',ref,{pages:'changed',since:candidate.baseRevision})).overview.map(row=>row.number),[2])
  await assert.rejects(execute('batch',ref,{commit:candidate.candidateId}),/REVISION_CONFLICT/)
  const items=(await execute('elements',ref,{number:2})).elements
  assert.equal(items.find(i=>i.role==='summary').align,'center')
  assert.equal(items.find(i=>i.id==='rect-canvas-rule').color,'4A5F5E')
  assert.equal((await check()).issues.some(i=>i.category==='rule'||i.category==='summary'),false)
  assert.equal((await read()).notes,'手动新讲稿')
  const painted=await execute('preview',ref,{pages:'all',restyle:{pages:'all',palette:'cinematic-dark'}})
  assert.equal(painted.overview.length,2)
  assert.ok(painted.candidateId)
  const edit=await execute('preview',ref,{number:2,updates:[{number:2,sectionName:'第二节'}]})
  assert.equal((await execute('batch',ref,{commit:edit.candidateId,patch:[{id:'text-canvas-title',color:'FF946B'}]})).state,'saved')
  assert.equal((await execute('outline',ref)).pages[1].sectionName,'第二节')
  assert.equal((await execute('elements',ref,{number:2})).elements.find(i=>i.id==='text-canvas-title').color,'FF946B')
  await assert.rejects(execute('batch',ref,{commit:painted.candidateId}),/REVISION_CONFLICT/)
  const pass={number:2,review:true,restyle:{operation:'bolder',pages:[2],focus:'text-canvas-title'}}
  const beforePass=await p.evaluate(async()=>(await window.saved()).revision)
  const reviewed=await execute('preview',ref,pass)
  assert.ok(reviewed.candidateId)
  assert.equal(reviewed.review.source,'preview-canvas')
  assert.equal(await p.evaluate(async()=>(await window.saved()).revision),beforePass)
  assert.deepEqual((await execute('batch',ref,{commit:reviewed.candidateId})).updated,[2])
  assert.equal((await execute('elements',ref,{number:2})).elements.find(i=>i.id==='text-canvas-title').bold,true)
  assert.ok(!JSON.stringify(await p.evaluate(async()=>(await window.saved()).draft)).includes(preferences.notes))
  const option=async(label,number,payload)=>({label,candidateId:(await execute('preview',ref,{number,...payload})).candidateId})
  const other=await option('另一页',1,{updates:[{number:1,title:'另一个标题'}]})
  const all=await option('整稿',2,{restyle:{pages:'all',palette:'paper-light'}})
  const ink=async(label,color)=>option(label,2,{updates:[{number:2,elements:[{id:'text-canvas-title',color}]}]})
  const a=await ink('浅绿','93E8CE'),b=await ink('暖橙','FFAC73')
  for(const compare of [[a],[a,a],[a,other],[all,b],[a,{...b,label:a.label}],[a,{...b,candidateId:'missing'}]])
    await assert.rejects(execute('batch',ref,{compare}))
  const restyle={reference:1,mode:'layout',pages:[2]}
  await assert.rejects(execute('preview',ref,{number:1,restyle}))
  const c=await option('沿用首版布局',2,{restyle})
  assert.ok(c.candidateId)
  const revisionNow=async()=>p.evaluate(async()=>(await window.saved()).revision)
  const originalRevision=await revisionNow()
  const show=async list=>{
    const result=await execute('batch',ref,{compare:list})
    assert.equal(result.state,'pending');assert.deepEqual(result.choices,list.map(i=>i.label))
    await p.getByRole('dialog',{name:'第 2 页 · 方案对比'}).waitFor()
    assert.equal(await revisionNow(),originalRevision)
  }
  await show([a,b,c])
  await p.keyboard.press('Escape');await active.waitFor()
  assert.equal(await revisionNow(),originalRevision)
  await read()
  await assert.rejects(execute('batch',ref,{compare:[a,b]}))
  const sourceTitle=(await execute('elements',ref,{number:1})).elements.find(i=>i.kind==='text'&&i.text==='第二次修改')
  const beforeChoice=await p.evaluate(()=>window.draft.pages)
  await show([await ink('浅绿','93E8CE'),await option('参考第一页',2,{restyle})])
  const click=name=>p.getByRole('button',{name,exact:true}).click({timeout:3500})
  await click('预览方案 A');await click('重选方案');await click('查看方案 B');await click('预览方案 B')
  assert.equal(await revisionNow(),originalRevision)
  await click('接受修改');await active.waitFor()
  const chosen=(await execute('elements',ref,{number:2})).elements.find(i=>i.id==='text-canvas-title')
  assert.equal(chosen.x,sourceTitle.x);assert.equal(chosen.y,sourceTitle.y)
  assert.equal(chosen.color,beforeChoice[1].adjustments['text-canvas-title'].color)
  assert.deepEqual(await p.evaluate(()=>window.draft.pages[0]),beforeChoice[0])
  assert.deepEqual(await p.evaluate(()=>window.draft.pages[1].canvas),beforeChoice[1].canvas)
  assert.equal((await read()).notes,'手动新讲稿')
  await p.locator('.draft-paper').focus();await p.keyboard.press('Control+z')
  await p.waitForFunction(()=>window.draft.pages[1].adjustments['text-canvas-title'].x===undefined)
  await p.locator('.draft-state[aria-label="已保存"]').waitFor();await active.waitFor()
  assert.deepEqual(await p.evaluate(()=>window.draft.pages),beforeChoice)
  await active.click()
  await p.getByLabel('AI 修改方式').selectOption('view')
  await mount()
  await active.waitFor()
  assert.equal(await p.getByLabel('AI 修改方式').inputValue(),'view')
  const view=await enter()
  assert.equal((await execute('status',view)).readOnly,true)
  const overview=await execute('audit',view,{story:true,rehearsal:true})
  assert.equal(overview.story.scope,'full');assert.equal(overview.rehearsal.available,false)
  assert.deepEqual(overview.story.pages.map(p=>p.title),['第二次修改','横线与结论'])
  await p.evaluate(()=>window.attachTrial())
  const partial=await execute('audit',view,{story:true,rehearsal:true,pages:[1]})
  assert.equal(partial.story.scope,'partial');assert.equal(partial.story.pages.length,1)
  assert.equal(partial.rehearsal.pages.length,1)
  const [row]=partial.rehearsal.pages
  assert.equal(row.number,1);assert.equal(row.speechSeconds,3);assert.equal(row.dwellSeconds,5)
  assert.equal(row.openQuestions,1);assert.equal(row.plannedSeconds,undefined)
  assert.doesNotMatch(JSON.stringify(partial),/模拟原话|模拟追问|secret|横线与结论|手动新讲稿/)
  assert.equal((await execute('audit',view,{story:true})).rehearsal,undefined)
  const far=await execute('audit',view,{viewing:{meters:30},pages:[2]})
  assert.deepEqual(far.viewing.pages.map(p=>p.number),[2])
  assert.ok(far.viewing.pages[0].smallText>0)
  assert.equal(far.viewing.config.width,1920)
  assert.doesNotMatch(JSON.stringify(far),/第二次修改|手动新讲稿|模拟追问/)
  await assert.rejects(execute('audit',view,{viewing:{meters:0}}))
  await assert.rejects(execute('audit',view,{viewing:{width:999}}))
  await assert.rejects(execute('audit',view,{viewing:{},format:'pdf'}))
  assert.equal((await execute('audit',view,{})).rehearsal,undefined)
  await assert.rejects(execute('batch',view,{compare:[a,b]}),/SCOPE_DENIED/)
  assert.equal((await execute('preview',view,{number:1,review:true,restyle:{operation:'quieter',pages:[1]}})).candidateId,undefined)
  assert.deepEqual(await execute('cloud',view,{action:'check'}),{connected:true,state:'local'})
  await assert.rejects(execute('cloud',view,{action:'sync'}),/SCOPE_DENIED/)
  assert.deepEqual(await p.evaluate(()=>window.transfers),['check'])
  assert.equal((await execute('preview',view,{number:1,updates:[{number:1,title:'只看'}]})).candidateId,undefined)
  await assert.rejects(execute('batch',view,{standardize}),/SCOPE_DENIED/)
  await assert.rejects(execute('batch',view,{updates:[{number:1,title:'禁止写入'}]}),/SCOPE_DENIED/)
  assert.equal(await p.evaluate(async()=>(await window.saved()).draft.pages[0].title),'第二次修改')
  await active.click()
  await p.locator('.draft-link-action').click()
  await p.locator('.draft-binding[aria-label="关联对话"]').waitFor()
  await mount()
  await p.locator('.draft-binding[aria-label="关联对话"]').waitFor()
  await assert.rejects(execute('read',view,[1]),/REF_REVOKED|REF_EXPIRED/)
  assert.deepEqual(errors,[])
  assert.equal(await p.evaluate(()=>window.testError),undefined)
  console.log('Continuous editing: two saved batches, read-back, audit, reload, task undo/redo, transaction guard, read-only and persisted unlink passed.')
}finally{bridge.commands.close();await browser.close()}
