import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {project,blank} from './src/studio/model'
import {useProjectDraft} from './src/studio/useProjectDraft'
import {useProjectCloud} from './src/workspace/useProjectCloud'
const p=project({name:'测试',theme:'jade',pages:[blank('测试')]})
const folder={root:{kind:'managed',id:p.id,name:'/mock/p'},deck:p.draft,stamp:'s'}
function App(){
  const draft=useProjectDraft(p,folder,()=>{},undefined,1)
  const cloud=useProjectCloud(draft,false,false,()=>window.settings=true)
  window.id=p.id
  window.saveDisk=async rapid=>{
    const next={...p,draft:{...p.draft,name:crypto.randomUUID()}}
    draft.current.current=draft.persisted.current=next
    draft.set(next)
    await draft.syncDraft(next.draft,rapid)
  }
  window.command=cloud.cloud
  return <div className="draft-source" data-attention="false"><span>本地已保存</span>{cloud.button}<button>复制</button><button className="draft-disconnect">断开源稿</button></div>
}
createRoot(document.querySelector('.draft-studio')).render(<App/>)`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'mock',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'mock'}))
  b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:`export const IconSettingsOutlineRegular=()=>null,Button='button'`}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage({viewport:{width:360,height:360}}),errors=[],calls=[]
  p.setDefaultTimeout(4000)
  p.on('pageerror',e=>errors.push(e.message))
  const state={connected:true,auto:true,range:'personal',personal:true,account:'private@example.org',conflicts:[]}
  let reject=false,writeError=false
  await p.route('**/*',r=>{
    const req=r.request()
    if(req.isNavigationRequest())return r.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'})
    if(req.url().endsWith('/performance'))return r.fulfill({json:{}})
    const data=req.postDataJSON(),{action}=data
    if(req.url().endsWith('/project-disk')){
      if(action==='write')return r.fulfill({json:writeError?{error:'磁盘写入失败'}:{text:data.text,stamp:'ok'}})
      if(['settings','locate'].includes(action))return r.fulfill({json:{path:action==='locate'?'/mock/p':'/mock'}})
    }
    if(!req.url().endsWith('/cloud')){errors.push(req.url());return r.abort()}
    calls.push(data)
    if(action==='check')return r.fulfill({json:{state:'remote'}})
    if(action==='sync'){
      if(reject)return r.fulfill({status:500,json:{error:'网络失败'}})
      state.last=Date.now();state.summary={traceId:'private',uploaded:1,reused:2,downloaded:0,durationMs:10}
    }
    return r.fulfill({json:state})
  })
  await p.goto('http://localhost/')
  await p.clock.install()
  await p.addStyleTag({content:readFileSync('src/studio/studio.css','utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const syncs=()=>calls.filter(c=>c.action==='sync'),button=p.locator('.draft-cloud')
  await button.waitFor()
  assert.equal(syncs().length,0)
  await p.evaluate(()=>window.saveDisk(false))
  await p.getByText('等待同步').waitFor()
  await p.clock.fastForward(6000)
  await p.evaluate(()=>window.saveDisk(false))
  await p.clock.fastForward(6000)
  assert.equal(syncs().length,0)
  await p.clock.fastForward(4100)
  await p.getByText(/上次/).waitFor()
  assert.equal(syncs().length,1)
  assert.deepEqual(syncs()[0],{action:'sync',root:'/mock',project:await p.evaluate(()=>window.id),automatic:true})
  await p.evaluate(()=>window.saveDisk(true))
  await p.getByText('等待同步').waitFor()
  await p.clock.fastForward(600)
  await p.getByText(/上次/).waitFor()
  assert.equal(syncs().length,2)
  const reply=await p.evaluate(()=>window.command('check',()=>true))
  assert.equal(JSON.parse(reply).state,'remote');assert.doesNotMatch(reply,/private|mock/)
  assert.equal(await p.evaluate(()=>window.command('sync',()=>false).then(()=>false,()=>true)),true)
  assert.equal(syncs().length,2)
  reject=true;await button.click();await p.getByText('同步失败').waitFor()
  reject=false;await button.click();await p.getByText(/上次/).waitFor()
  assert.equal(syncs().length,4)
  assert.equal(syncs()[3].automatic,false)
  state.conflicts=['project/'+await p.evaluate(()=>window.id)]
  await button.click();await p.getByText('核对冲突').waitFor();await button.click()
  assert.ok(await p.evaluate(()=>window.settings))
  assert.equal(await p.locator('.draft-source').evaluate(el=>el.scrollWidth-el.clientWidth),0)
  state.conflicts=[]
  await p.evaluate(()=>window.dispatchEvent(new Event('coach-cloud-update')))
  await p.getByText(/上次/).waitFor()
  await p.evaluate(()=>window.saveDisk(true));state.auto=false
  await p.clock.fastForward(700);await p.getByText(/上次/).waitFor()
  assert.equal(syncs().length,5)
  state.auto=true;state.range='project';state.last=0;writeError=true
  await p.evaluate(()=>window.dispatchEvent(new Event('coach-cloud-update')))
  await p.getByText('立即同步').waitFor()
  await p.evaluate(()=>window.saveDisk(true));await p.clock.fastForward(11000)
  assert.equal(syncs().length,5)
  state.connected=false
  await p.evaluate(()=>window.dispatchEvent(new Event('coach-cloud-update')))
  await button.waitFor({state:'detached'})
  assert.deepEqual(errors,[])
  console.log('项目源稿保存、连续改稿、只读检查、脱敏、撤权、失败重试、冲突与自动同步关闭通过')
}finally{await browser.close()}
