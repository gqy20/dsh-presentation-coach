import {parseArgs} from 'node:util'
import {readFileSync,writeFileSync,mkdirSync,existsSync,statSync} from 'node:fs'
import {join,resolve,dirname,basename} from 'node:path'
import {execFileSync} from 'node:child_process'
import JSZip from 'jszip'
import {loadScenario} from './live-scenario.mjs'
import {runMetrics,averageRuns,compareRuns,loadBaseline,renderRun,renderSummary,modelOf} from './live-metrics.mjs'
import {packProject,ensureProfileBase,installPlugin,startWeb,openWorkspace,newSession,ensurePanel} from './live-web.mjs'
import {analyze} from './session-usage.mjs'
import {LiveError,listSessions,findSession,waitTurn} from './live-session.mjs'

const {values}=parseArgs({options:{
  scenario:{type:'string',default:'seminar'},repeat:{type:'string',default:'1'},out:{type:'string'},
  baseline:{type:'string'},profile:{type:'string',default:'coach-live'},home:{type:'string'},
  headed:{type:'boolean',default:false},timeout:{type:'string',default:'480'},
  'max-tokens':{type:'string',default:'2000000'},'max-requests':{type:'string',default:'40'},
  'dry-run':{type:'boolean',default:false}
}})
const repeat=Number(values.repeat),stepTimeout=Number(values.timeout)*1000
const maxTokens=Number(values['max-tokens']),maxRequests=Number(values['max-requests'])
if(!Number.isInteger(repeat)||repeat<1||repeat>5)throw Error('--repeat 需为 1–5')
if(!(stepTimeout>=30000&&stepTimeout<=3600000))throw Error('--timeout 需为 30–3600 秒')
if(!(maxTokens>0&&maxRequests>0))throw Error('预算需为正数')

const git=args=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
const pkg=JSON.parse(readFileSync('package.json','utf8'))
const runtimePath=join(process.env.LOCALAPPDATA,'Programs','DeepSeek Harness','resources','runtime','primary-runtime','runtime.json')
const build={id:git(['rev-parse','--short','HEAD'])+(git(['status','--porcelain'])?'-dirty':''),
  version:pkg.version,dsh:existsSync(runtimePath)?JSON.parse(readFileSync(runtimePath,'utf8')).desktopVersion:'unknown'}

const scenarioFile=join('tests','live','scenarios',values.scenario+'.yaml')
if(!existsSync(scenarioFile))throw Error('找不到场景 '+scenarioFile)
const scenario=loadScenario(scenarioFile)
const out=resolve(values.out??join('.build-tmp','live',build.id,new Date().toISOString().slice(0,19).replaceAll(':','-')))
mkdirSync(out,{recursive:true})
const home=resolve(values.home??join(process.env.USERPROFILE,'.dsh'))
const profileDir=ensureProfileBase({home,profile:values.profile})
const tgz=packProject(join(profileDir,'plugin'))
installPlugin({home,profile:values.profile,tgz})

if(values['dry-run']){
  console.log(JSON.stringify({scenario:{id:scenario.id,version:scenario.version,hash:scenario.hash,steps:scenario.steps.length},
    build,tgz,profile:profileDir},null,2))
  process.exit(0)
}

const server=await startWeb({home,profile:values.profile})
console.log('DSH Web',server.url.replace(/token=.*/,'token=<redacted>'))
const runs=[]
try{
  for(let index=1;index<=repeat;index++){
    const dir=join(out,'run-'+String(index).padStart(2,'0'))
    mkdirSync(dir,{recursive:true})
    console.log('\nrun '+index+'/'+repeat)
    const run=await runOnce({server,scenario,dir,home,headed:values.headed,stepTimeout,maxTokens,maxRequests,build})
    runs.push(run)
    writeFileSync(join(dir,'metrics.json'),JSON.stringify(run,null,2)+'\n')
    writeFileSync(join(dir,'report.md'),renderRun(run))
    console.log('run '+index+' '+run.status+' · '+run.totals.total+' tok · '+run.durationSeconds+'s · '+run.model)
    if(run.status==='error')break
  }
}finally{server.stop()}

const comparison=values.baseline?compareRuns(runs,loadBaseline(values.baseline)):null
const summary={scenario:{id:scenario.id,version:scenario.version,hash:scenario.hash},build,average:averageRuns(runs),comparison,
  runs:runs.map(run=>({status:run.status,sessionHash:run.sessionHash,totals:run.totals,cacheHitPercent:run.cacheHitPercent,
    durationSeconds:run.durationSeconds,assertions:run.assertions,error:run.error}))}
writeFileSync(join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n')
const report=renderSummary(runs,comparison,{build,scenario})
writeFileSync(join(out,'report.md'),report)
console.log('\n'+report)
if(runs.some(run=>run.status!=='pass'))process.exitCode=1

async function exportProject(page,dir,id){
  try{
    const ui=await ensurePanel(page)
    if(!await ui.isVisible())return null
    const pending=page.waitForEvent('download',{timeout:15000}).catch(()=>null)
    await ui.getByRole('button',{name:'导出',exact:true}).first().click()
    await ui.getByRole('button',{name:'导出项目'}).click()
    const download=await pending
    if(!download)return null
    const file=join(dir,'project-'+id+'.json')
    await download.saveAs(file)
    return JSON.parse(readFileSync(file,'utf8'))
  }catch{return null}
}

async function exportPptx(page,dir){
  try{
    const ui=await ensurePanel(page)
    if(!await ui.isVisible())return null
    const pending=page.waitForEvent('download',{timeout:30000}).catch(()=>null)
    await ui.getByRole('button',{name:'导出',exact:true}).first().click()
    await ui.getByRole('button',{name:'PPT',exact:true}).click()
    const download=await pending
    if(!download)return null
    const file=join(dir,'presentation.pptx')
    await download.saveAs(file)
    return file
  }catch{return null}
}

async function inspectPptx(file){
  const zip=await JSZip.loadAsync(readFileSync(file))
  return {file,bytes:statSync(file).size,
    slides:zip.file(/^ppt\/slides\/slide\d+\.xml$/)?.length??0,
    notes:zip.file(/^ppt\/notesSlides\/notesSlide\d+\.xml$/)?.length??0}
}

async function capture(page,dir,id){
  const panel=await ensurePanel(page)
  const paper=panel.locator('.draft-paper').last()
  if(!await paper.isVisible().catch(()=>false))return null
  const file=join(dir,'screenshot-'+id+'.png')
  await paper.screenshot({path:file})
  return file
}

async function limit(promise,ms,message){
  let timer
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new LiveError('UI_TIMEOUT',message)),ms)})])}
  finally{clearTimeout(timer)}
}

async function evaluateAssertions(scenario,projects,pptxInfo){
  const results=[]
  for(const step of scenario.steps){
    const expect=step.expect??{},project=projects[step.id]
    if('saved' in expect)results.push({id:step.id+'.saved',pass:expect.saved===!!project,actual:!!project})
    if('pages' in expect)results.push({id:step.id+'.pages',pass:project?.pages.length===expect.pages,actual:project?.pages.length??'project_unavailable'})
    if('notes' in expect){
      const count=project?.pages.filter(page=>page.notes?.trim()).length
      results.push({id:step.id+'.notes',pass:count===expect.notes,actual:count??'project_unavailable'})
    }
    for(const key of ['title','seconds','layout']){
      const rule=expect[key]
      if(!rule)continue
      const actual=project?.pages[rule.page-1]?.[key]
      results.push({id:step.id+'.'+key,pass:actual===rule.equals,actual:actual??'page_unavailable'})
    }
    const file=expect.export
    if(!file)continue
    const extension=pptxInfo.file?.split('.').pop()
    results.push({id:step.id+'.export.format',pass:file.format==='both'||file.format===extension,actual:extension??'not_exported'})
    if(file.slides!==undefined)results.push({id:step.id+'.export.slides',pass:pptxInfo.slides===file.slides,actual:pptxInfo.slides})
    if(file.notes!==undefined)results.push({id:step.id+'.export.notes',pass:pptxInfo.notes===file.notes,actual:pptxInfo.notes})
  }
  return results
}

async function runOnce({server,scenario,dir,home,headed,stepTimeout,maxTokens,maxRequests,build}){
  const workspace=await openWorkspace(server.url,{headless:!headed})
  const {page}=workspace
  const before=new Set(listSessions(home))
  const startedAt=Date.now()
  let sessionFile,rows,summary,status='pass',error,pptxInfo
  const projects={},screenshots=[]
  try{
    await newSession(page)
    for(const [index,step] of scenario.steps.entries()){
      const turn=index+1
      const downloadPromise=step.expect?.export?page.waitForEvent('download',{timeout:stepTimeout}).catch(()=>null):null
      await workspace.composer().fill('')
      await workspace.composer().fill(step.prompt)
      await workspace.composer().press('Enter')
      sessionFile??=await findSession(before,step.prompt,stepTimeout,home,startedAt)
      rows=await waitTurn(sessionFile,turn,stepTimeout)
      summary=analyze(readFileSync(sessionFile),basename(dirname(sessionFile)))
      console.log('  '+step.id+' turn ended · '+summary.totals.total+' tok')
      if((summary.totals.total??0)>maxTokens)throw new LiveError('BUDGET_EXCEEDED','Token 用量超过 '+maxTokens)
      if((summary.totals.requests??0)>maxRequests)throw new LiveError('BUDGET_EXCEEDED','模型请求超过 '+maxRequests)
      projects[step.id]=await limit(exportProject(page,dir,step.id),30000,'导出项目超时')
      screenshots.push(await limit(capture(page,dir,step.id),15000,'截图超时'))
      console.log('  '+step.id+' project '+!!projects[step.id])
      if(downloadPromise){
        const download=await downloadPromise
        if(download){const file=join(dir,'presentation.pptx');await download.saveAs(file);pptxInfo=await inspectPptx(file)}
      }
      console.log('  '+step.id+' done')
    }
    if(!pptxInfo){
      const file=await limit(exportPptx(page,dir),60000,'导出 PPTX 超时')
      if(file)pptxInfo=await inspectPptx(file)
    }
    pptxInfo??={file:null,bytes:0,slides:0,notes:0}
    const assertions=await evaluateAssertions(scenario,projects,pptxInfo)
    if(assertions.some(item=>!item.pass))status='fail'
    return runMetrics({scenario,build,model:modelOf(rows),rows,summary,sessionId:basename(dirname(sessionFile)),assertions,
      artifacts:{pptxBytes:pptxInfo.bytes,slides:pptxInfo.slides,notes:pptxInfo.notes,screenshots:screenshots.filter(Boolean).length},status})
  }catch(caught){
    error=caught instanceof LiveError?{code:caught.code,message:caught.message}:{code:'RUN_FAILED',message:caught.message}
    status='error'
    const empty={totals:{requests:0,input:0,cache:0,output:0,total:0,calls:0,ppt:0,errors:0},turns:{},errorsByCode:{}}
    return runMetrics({scenario,build,model:rows?modelOf(rows):'unknown',rows:rows??[],summary:summary??empty,
      sessionId:sessionFile?basename(dirname(sessionFile)):'none',assertions:[],
      artifacts:{pptxBytes:0,slides:0,notes:0,screenshots:screenshots.filter(Boolean).length},status,error})
  }finally{
    if(rows)try{writeFileSync(join(dir,'events.jsonl'),rows.map(row=>JSON.stringify(row)).join('\n')+'\n')}catch{}
    await limit(workspace.close(),10000,'关闭浏览器超时').catch(()=>{})
  }
}
