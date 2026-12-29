import {Icon} from '../studio/Tools'
import {useEffect,useState} from 'react'
import {api} from './transport'
import {SavedCredential,SecretInput} from './SavedCredential'
import {read,save} from './storage'
import {readPersonal,parsePersonal,storePersonal} from '../studio/templates'
import {discoverProjects} from '../studio/managed'
import {syncRecords} from './archive'

export const stages:Record<string,string>={auth:'验证账号',sync:'云端同步',scan:'检查本机文件','folder-check':'检查云端目录','folder-create':'创建云端目录','index-read':'读取索引','index-write':'保存索引','file-read':'下载文件','file-write':'上传文件'}
type Side={name:string;pages:{id:string;title:string;number:number;digest:string}[]}
type Comparison={token:string;local:Side;remote:Side;assets:boolean;settings:boolean}
function differences(a:Side,b:Side){
  return a.pages.filter(p=>!b.pages.some(q=>q.id===p.id&&q.digest===p.digest&&q.number===p.number))
    .map(p=>p.number+' '+p.title).join('、')||'页面一致'
}
export type Status={range?:'project'|'library'|'personal';stage?:string;selective?:boolean;available?:string[];summary?:{traceId:string;uploaded:number;downloaded:number;reused:number;durationMs:number};failure?:{at:number;stage:string;traceId:string;code:string};retryAt?:number;busy?:boolean;connected:boolean;account:string;folder:string;auto:boolean;personal:boolean;last?:number;upload:number;download:number;size:number;conflicts:string[]}
export const status=(project?:string):Promise<Status>=>api('cloud',{action:'status',project})
const mib=(n:number)=>n<1000000?Math.ceil(n/1000)+' KB':(n/1000000).toFixed(1)+' MB'
async function profile(){
  const templates=readPersonal(),rules=await read<string>('followup-rule')
  return JSON.stringify({templates:templates.length?templates:undefined,rules:rules||undefined})
}
let current:Promise<Status>|undefined
async function transfer(root:string,s:Status,pull?:string,project?:string,automatic=false){
  if(project)return api('cloud',{action:'sync',root,project,automatic})
  if(s.range==='project'&&!pull)throw Error('请先打开项目')
  const preferences=s.personal&&!pull?await profile():undefined
  const res=await api('cloud',{action:'sync',root,preferences,pull,automatic})
  if(preferences&&res.preferences){
    if(preferences!==await profile())throw Error('同步期间修改了模板或规则，请重新同步')
    const data=JSON.parse(res.preferences)
    if(data.rules!==undefined&&(typeof data.rules!=='string'||data.rules.length>50000))throw Error('云端规则无效')
    const templates=parsePersonal(data.templates??[])
    storePersonal(templates)
    await save('followup-rule',data.rules??'')
    window.dispatchEvent(new Event('coach-rules-downloaded'))
  }
  const {blocked}=await discoverProjects()
  const {failed}=await syncRecords()
  if(blocked||failed)throw Error('部分文件还不能打开，请检查项目副本和素材')
  return res
}
export function sync(root:string,s:Status,pull?:string,project?:string,automatic=false):Promise<Status>{
  if(current)throw Error('正在同步，请稍后再试')
  return current=transfer(root,s,pull,project,automatic).finally(()=>{
    current=undefined
    window.dispatchEvent(new CustomEvent('coach-cloud-update',{detail:project}))
  })
}
export function useCloudSync(locked:boolean,warn:(message:string)=>void){
  useEffect(()=>{
    if(locked)return
    let alive=true
    const run=async()=>{
      if(!alive||document.hidden||current)return
      try{
        const s=await status()
        if(!alive||s.range==='project'||!s.connected||!s.auto||s.busy||Date.now()<(s.retryAt??0)||Date.now()-(s.failure?.at??s.last??0)<240000)return
        const {path}=await api('project-disk',{action:'settings'})
        if(!alive)return
        const result=await sync(path,s,undefined,undefined,true)
        if(result.conflicts.length)warn('同步冲突 · 在存储与同步中处理')
      }catch(e){if(alive)warn(e instanceof Error?e.message:'坚果云同步失败')}
    }
    const timer=setInterval(run,300000)
    const first=setTimeout(run,15000)
    return ()=>{alive=false;clearTimeout(first);clearInterval(timer)}
  },[locked])
}
type CloudProps={root:string;disabled:boolean;scope:string;project?:string;projectName?:string}
const ranges={project:'当前项目',library:'全部项目',personal:'全部项目及偏好'} as const
type Range=keyof typeof ranges
function rangeOf(s:Status):Range{return s.connected?s.range??(s.personal?'personal':'library'):'project'}
export function CloudPanel(props:CloudProps){
  return <CloudSettings key={JSON.stringify([props.root,props.project])} {...props}/>
}
function CloudSettings({root,disabled,scope,project,projectName}:CloudProps){
  const [state,set]=useState<Status>()
  const [review,showReview]=useState<{key:string;data:Comparison}>()
  async function compare(key:string,accept?:string){
    wait(true);fail('');notice('')
    try{
      const result=await api('cloud',{action:'sync',root,project:target,compare:key,accept})
      if(!accept)showReview({key,data:result.comparison})
      else{
        window.dispatchEvent(new CustomEvent('coach-cloud-update',{detail:target}))
        showReview(undefined);set(await status(target))
        await discoverProjects()
        notice('已保留本机副本，原项目采用云端版本。')
      }
    }catch(e){showReview(undefined);fail(e instanceof Error?e.message:'无法对比')}
    finally{wait(false)}
  }
  const [mode,chooseMode]=useState<'view'|'replace'|'disconnect'>('view')
  function switchMode(next:typeof mode){chooseMode(next);secret('');fail('');notice('')}
  const [account,user]=useState(''),[password,secret]=useState(''),[folder,dir]=useState('PresentationCoach')
  const [draft,edit]=useState({auto:false,selective:false,range:'project' as Range})
  const {range,auto,selective}=state?.connected?{range:rangeOf(state),auto:state.auto,selective:!!state.selective}:draft
  const single=range==='project',target=single?project:undefined,missing=single&&!target
  const options={range,auto,selective,personal:range==='personal'}
  const [busy,wait]=useState(false),[error,fail]=useState(''),[message,notice]=useState('')
  const [refresh,reload]=useState(0)
  async function scoped(s:Status){return rangeOf(s)==='project'&&s.connected&&project?status(project):s}
  useEffect(()=>{
    let live=true,sequence=0
    if(busy)return
    let timer:number|undefined
    async function readStatus(){
      const request=++sequence
      try{
        const s=await scoped(await status())
        if(!live||request!==sequence)return
        set(s)
        if(s.busy)timer=window.setTimeout(readStatus,1500)
      }catch{if(live&&request===sequence){set(undefined);fail('无法读取坚果云设置')}}
    }
    if(!state)void readStatus()
    else if(state.busy)timer=window.setTimeout(readStatus,1500)
    const update=()=>{clearTimeout(timer);showReview(undefined);switchMode('view');void readStatus()}
    window.addEventListener('coach-cloud-update',update)
    return ()=>{live=false;clearTimeout(timer);window.removeEventListener('coach-cloud-update',update)}
  },[refresh,busy,state?.busy])
  async function change(patch:Partial<typeof draft>){
    const next={range,auto,selective,...patch}
    showReview(undefined);fail('');notice('')
    if(!state?.connected){edit(next);return}
    wait(true)
    try{
      const result=await api('cloud',{action:'options',root,...next,personal:next.range==='personal'})
      window.dispatchEvent(new CustomEvent('coach-cloud-update'))
      set(await scoped(result))
    }catch(e){set(undefined);fail(e instanceof Error?e.message:'设置未保存')}
    finally{wait(false)}
  }
  async function run(action:string,pull?:string){
    if(!state||action==='sync'&&missing)return
    showReview(undefined);fail('');notice('');wait(true)
    try{
      if(action==='sync'){
        const result=await sync(root,state,pull,target)
        set(pull?await status():result)
      }else if(action==='disconnect'){
        await api('cloud',{action})
        window.dispatchEvent(new CustomEvent('coach-cloud-update'))
        set(undefined);switchMode('view');user('');dir('PresentationCoach');edit({range:'project',auto:false,selective:false})
        notice('已断开，保留本机和云端文件')
      }else{
        const result=await api('cloud',action==='replace-password'?{action,root,account:state.account,folder:state.folder,password}:{action,root,account,password,folder,...options})
        if(result.tested)notice('账号验证成功，未上传文件')
        else{switchMode('view');window.dispatchEvent(new CustomEvent('coach-cloud-update'));set(undefined);set(await scoped(result));if(action==='replace-password')notice('应用密码已更新')}
      }
    }catch(e){
      if(action==='sync')await status().then(scoped).then(set).catch(()=>{})
      fail(e instanceof Error?e.message:'请检查网络和应用密码')
    }
    finally{wait(false)}
  }
  const ready=account.trim()&&password&&folder.trim()
  const inactive=disabled||busy||!!state?.busy||!state
  const locked=inactive||mode!=='view'
  const history=state?.connected&&!missing?state:undefined
  const failure=history?.failure,summary=history?.summary
  const retry=state?.retryAt&&state.retryAt>Date.now()?new Date(state.retryAt).toLocaleTimeString():undefined
  const allowed=(key:string)=>single?!!target&&key==='project/'+target:
    key==='preferences'?range==='personal':key.startsWith('project/')||scope!=='off'
  const conflicts=history?.conflicts.filter(allowed)??[]
  const extras=[range==='personal'&&'个人模板和追问规则',scope!=='off'&&'复盘记录',scope==='audio'&&'录音'].filter(Boolean)
  return <section aria-label="坚果云" className="coach-cloud">
    <div className="cloud-head"><Icon name="cloud" size={20}/><strong>坚果云</strong>
      <span className="cloud-state" aria-live="polite" data-tone={busy||state?.busy?'busy':error||failure?'error':conflicts.length?'warn':state?.connected?'ok':'idle'}>
        {busy?'处理中':state?.busy?stages[state.stage??'']??'同步中':error||failure?'需要检查':conflicts.length?'有冲突':state?.connected?'已连接':state?'未连接':'读取中'}</span>
      {state?.connected?mode==='view'&&<button disabled={locked} title="移除凭据，保留本机和云端文件" onClick={()=>switchMode('disconnect')}>断开</button>:
        <a href="https://help.jianguoyun.com/?p=2064" target="_blank" rel="noreferrer">获取应用密码</a>}
    </div>
    {!state?error&&<button onClick={()=>{fail('');reload(refresh+1)}}>重试</button>:<>
    {state.connected?<div className="cloud-linked">
      <span className="cloud-account">{state.account} · /{state.folder}</span>
      {mode==='view'?<SavedCredential key={root+state.account} kind="cloud" disabled={locked} edit={()=>switchMode('replace')}/>:<>
        {mode==='replace'?<SecretInput label="新应用密码" placeholder="新应用密码" value={password} change={v=>{secret(v);fail('')}} disabled={inactive}/>:<small>断开后移除凭据，保留本机和云端文件。</small>}
        {error&&<small role="alert">{error}</small>}
        <div className="coach-secret-controls"><button type="button" disabled={inactive} onClick={()=>switchMode('view')}>取消</button>
          {mode==='replace'?<button type="button" disabled={inactive||!password.trim()} onClick={()=>void run('replace-password')}>测试并保存</button>:
            <button type="button" data-danger disabled={inactive} onClick={()=>void run('disconnect')}>确认断开</button>}</div>
      </>}
    </div>:<>
      <div className="cloud-fields">
        <label><Icon name="mail"/><input placeholder="坚果云邮箱" aria-label="坚果云邮箱" type="email" autoComplete="off" value={account} disabled={locked} onChange={e=>user(e.target.value)}/></label>
        <SecretInput label="应用密码" placeholder="应用密码" value={password} change={secret} disabled={locked} focus={false}/>
        <label title="云端文件夹"><Icon name="file"/><input aria-label="云端文件夹" placeholder="云端文件夹" value={folder} disabled={locked} onChange={e=>dir(e.target.value)}/></label>
      </div>
    </>}
    <div className="storage-modes cloud-range" role="group" aria-label="同步范围">
      {(Object.keys(ranges) as Range[]).map(r=><button type="button" key={r} disabled={locked} aria-pressed={range===r} onClick={()=>{if(r!==range)void change({range:r})}}>{ranges[r]}</button>)}
    </div>
    <small>{single?missing?'请先打开项目':`仅同步「${projectName||project?.slice(0,8)}」，不含试讲和个人偏好`:
      extras.length?`目录内项目，另含${extras.join('、')}`:'仅同步目录内的项目'}</small>
    <div className="cloud-options">
      <label className="draft-preference"><span>自动同步<small>当前项目保存 10 秒后同步，AI 改稿保存后尽快同步。每 5 分钟检查所选范围。</small></span>
        <input aria-label="自动同步" type="checkbox" role="switch" checked={auto} disabled={locked} onChange={()=>void change({auto:!auto})}/></label>
      {!single&&<label className="draft-preference"><span>按需下载<small>选中云端新项目时下载</small></span>
        <input aria-label="按需下载" type="checkbox" role="switch" checked={selective} disabled={locked} onChange={()=>void change({selective:!selective})}/></label>}
    </div>
    {state.connected?<>
      {history&&<div className="cloud-actions">
        <small aria-live="polite" title={summary?.traceId}>{history.last?'上次同步 '+new Date(history.last).toLocaleString():'尚未同步'}
          {summary&&<><br/>上传 {summary.uploaded} · 下载 {summary.downloaded} · 复用 {summary.reused} · {(summary.durationMs/1000).toFixed(1)} 秒</>}
          {!single&&!!history.last&&<><br/>项目库 {mib(history.size)} · 累计上传 {mib(history.upload)} · 下载 {mib(history.download)}</>}
        </small>
        <button className="cloud-primary" disabled={locked} onClick={()=>void run('sync')}>{failure?'重试':'立即同步'}</button>
      </div>}
      {failure&&<p role="alert" title={failure.traceId}>{stages[failure.stage]??'同步'}失败 · {failure.code} · {failure.traceId.slice(0,8)}{retry&&'，请在 '+retry+' 后重试'}</p>}
      {selective&&!single&&history?.available?.filter(k=>k.startsWith('project/')).map(key=><button key={key} disabled={locked} onClick={()=>void run('sync',key)}>下载云端项目 {key.slice(8,16)}</button>)}
      {!!conflicts.length&&<p role="alert">{conflicts.length} 项待核对，已保留双方版本。</p>}
      {conflicts.map(key=>!key.startsWith('project/')?<small key={key}>{key==='preferences'?'模板与规则':'试讲记录 '+key.split('/')[1]?.slice(0,8)}</small>:review?.key===key?<div key={key} className="cloud-compare">
        <p>本机 · {review.data.local.name}　{differences(review.data.local,review.data.remote)}</p>
        <p>云端 · {review.data.remote.name}　{differences(review.data.remote,review.data.local)}</p>
        {(review.data.settings||review.data.assets)&&<small>{review.data.settings?'项目设置有变化 ':''}{review.data.assets?'素材有变化':''}</small>}
        {!single&&<small>本机副本会在下次全库同步时上传。</small>}
        <div className="cloud-actions"><button disabled={locked} onClick={()=>showReview(undefined)}>取消</button>
          <button disabled={locked} onClick={()=>void compare(key,review.data.token)}>另存本机副本并采用云端</button></div>
      </div>:<button key={key} disabled={locked} onClick={()=>void compare(key)}>对比项目 {single?projectName||key.slice(8,16):key.slice(8,16)}</button>)}
    </>:<div className="cloud-actions">
        <small>已用同步盘可跳过</small>
        <div className="cloud-connect">
          <button disabled={locked||!ready} onClick={()=>void run('test')}>测试连接</button>
          <button className="cloud-primary" disabled={locked||!ready} onClick={()=>void run('connect')}>连接</button>
        </div>
      </div>}
    </>}
    {error?mode==='view'&&<p role="alert">{error}</p>:message&&<small role="status">{message}</small>}
  </section>
}
