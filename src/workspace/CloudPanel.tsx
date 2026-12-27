import {Icon} from '../studio/Tools'
import {useEffect,useState} from 'react'
import {api} from './transport'
import {SavedCredential} from './SavedCredential'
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
type Status={selective?:boolean;available?:string[];summary?:{traceId:string;uploaded:number;downloaded:number;reused:number;durationMs:number};failure?:{at:number;stage:string;traceId:string;code:string};retryAt?:number;busy?:boolean;connected:boolean;account:string;folder:string;auto:boolean;personal:boolean;last?:number;upload:number;download:number;size:number;conflicts:string[]}
const status=():Promise<Status>=>api('cloud',{action:'status'})
const mib=(n:number)=>n<1000000?Math.ceil(n/1000)+' KB':(n/1000000).toFixed(1)+' MB'
async function profile(){
  const templates=readPersonal(),rules=await read<string>('followup-rule')
  return JSON.stringify({templates:templates.length?templates:undefined,rules:rules||undefined})
}
let current:Promise<Status>|undefined
async function transfer(root:string,s:Status,pull?:string){
  const preferences=s.personal?await profile():undefined
  const res=await api('cloud',{action:'sync',root,preferences,pull})
  if(s.personal&&res.preferences){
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
function sync(root:string,s:Status,pull?:string){
  if(current&&pull)throw Error('正在同步，请稍后下载')
  return current??=transfer(root,s,pull).finally(()=>{current=undefined})
}
export function useCloudSync(locked:boolean,warn:(message:string)=>void){
  useEffect(()=>{
    if(locked)return
    let alive=true
    const run=async()=>{
      if(!alive||document.hidden||current)return
      try{
        const s=await status()
        if(!alive||!s.connected||!s.auto||s.busy||Date.now()<(s.retryAt??0)||Date.now()-(s.failure?.at??s.last??0)<240000)return
        const {path}=await api('project-disk',{action:'settings'})
        if(!alive)return
        const result=await sync(path,s)
        if(result.conflicts.length)warn('同步冲突 · 在存储与同步中处理')
      }catch(e){if(alive)warn(e instanceof Error?e.message:'坚果云同步失败')}
    }
    const timer=setInterval(run,300000)
    const first=setTimeout(run,15000)
    return ()=>{alive=false;clearTimeout(first);clearInterval(timer)}
  },[locked])
}
export function CloudPanel({root,disabled,scope}:{root:string;disabled:boolean;scope:string}){
  const [state,set]=useState<Status>()
  const [review,showReview]=useState<{key:string;data:Comparison}>()
  async function compare(key:string,accept?:string){
    wait(true);fail('');notice('')
    try{
      const result=await api('cloud',{action:'sync',root,compare:key,accept})
      if(!accept)showReview({key,data:result.comparison})
      else{
        showReview(undefined);set(result)
        await discoverProjects()
        notice('已保留本机副本，原项目采用云端版本。副本将参加下次同步。')
      }
    }catch(e){showReview(undefined);fail(e instanceof Error?e.message:'无法对比')}
    finally{wait(false)}
  }
  const [visible,reveal]=useState(false)
  const [account,user]=useState(''),[password,secret]=useState(''),[folder,dir]=useState('PresentationCoach')
  const [selective,choose]=useState(false)
  const [auto,periodic]=useState(false),[personal,include]=useState(false)
  const [busy,wait]=useState(false),[error,fail]=useState(''),[message,notice]=useState('')
  useEffect(()=>{
    let live=true
    showReview(undefined);secret('');reveal(false);set(undefined);fail('');notice('')
    void status().then(s=>{
      if(!live)return
      set(s);choose(!!s.selective);user(s.account??'');dir(s.folder||'PresentationCoach');periodic(!!s.auto);include(!!s.personal)
    }).catch(()=>{if(live)fail('无法读取坚果云设置')})
    return ()=>{live=false}
  },[root])
  async function change(nextAuto:boolean,nextPersonal:boolean,nextSelective=selective){
    if(state?.connected){
      wait(true);fail('');notice('')
      try{set(await api('cloud',{action:'options',selective:nextSelective,auto:nextAuto,personal:nextPersonal,root}))}
      catch(e){fail(e instanceof Error?e.message:'设置未保存');return}
      finally{wait(false)}
    }
    choose(nextSelective);periodic(nextAuto);include(nextPersonal)
  }
  const options=<>
    <label className="draft-preference" title="仅影响此设备尚未下载的项目">按需下载
      <input type="checkbox" role="switch" checked={selective} disabled={disabled||busy} onChange={()=>void change(auto,personal,!selective)}/></label>
    <label className="draft-preference" title="工作区空闲时每 5 分钟同步">自动同步
      <input type="checkbox" role="switch" checked={auto} disabled={disabled||busy} onChange={()=>void change(!auto,personal)}/></label>
    <label className="draft-preference" title="同步个人模板与试讲追问规则">模板与规则
      <input type="checkbox" role="switch" checked={personal} disabled={disabled||busy} onChange={()=>void change(auto,!personal)}/></label>
  </>
  async function run(action:string,pull?:string){
    showReview(undefined);fail('');notice('');wait(true)
    try{
      if(action==='sync'&&state){
        const result=await sync(root,state,pull)
        set(result)
        if(!result.conflicts.length)notice('同步完成')
      }else if(action==='disconnect'){
        await api('cloud',{action})
        set(await status());secret('');user('');periodic(false);include(false)
        notice('已断开，保留本机和云端文件')
      }else{
        const result=await api('cloud',{action,root,account,password,folder,auto,personal,selective})
        if(result.tested)notice('账号验证成功，未上传文件')
        else{set(result);secret('');reveal(false)}
      }
    }catch(e){
      if(action==='sync')await status().then(set).catch(()=>{})
      fail(e instanceof Error?e.message:'请检查网络和应用密码')
    }
    finally{wait(false)}
  }
  const ready=account.trim()&&password&&folder.trim()
  const locked=disabled||busy
  const failure=state?.failure
  const retry=state?.retryAt&&state.retryAt>Date.now()?new Date(state.retryAt).toLocaleTimeString():undefined
  return <section aria-label="坚果云" className="coach-cloud">
    <div className="cloud-head"><Icon name="cloud" size={20}/><strong>坚果云</strong>
      <span className="cloud-state" data-tone={busy?'busy':error||failure?'error':state?.conflicts?.length?'warn':state?.connected?'ok':'idle'}>
        {busy?(state?.connected?'同步中':'验证中'):error||failure?'需要检查':state?.conflicts?.length?'有冲突':state?.connected?(state.last?'已同步':'已连接'):'未连接'}</span>
      {state?.connected?<button disabled={locked} onClick={()=>void run('disconnect')}>断开</button>:
        <a href="https://help.jianguoyun.com/?p=2064" target="_blank" rel="noreferrer">获取应用密码</a>}
    </div>
    {state?.connected?<div className="cloud-linked">
      <div>账号 <span className="cloud-account">{state.account}</span> · /{state.folder}</div>
      {!busy&&<SavedCredential key={root+state.account} kind="cloud"/>}
      <small>{state.last?'上次同步 '+new Date(state.last).toLocaleString():'尚未同步'} · {state.auto?'每 5 分钟同步':'手动同步'}</small>
      {failure&&<p role="alert" title={failure.traceId}>{stages[failure.stage]??'同步'}失败 · {failure.code} · {failure.traceId.slice(0,8)}{retry&&'，请在 '+retry+' 后重试'}</p>}
      {state.summary&&!failure&&<small title={state.summary.traceId}>上次上传 {state.summary.uploaded} · 下载 {state.summary.downloaded} · 复用 {state.summary.reused} · {(state.summary.durationMs/1000).toFixed(1)} 秒</small>}
      {!!state.last&&<small>项目库 {mib(state.size)}　累计上传 {mib(state.upload)}　下载 {mib(state.download)}</small>}
      {state.selective&&state.available?.map(key=><button key={key} disabled={locked} onClick={()=>void run('sync',key)}>下载云端项目 {key.slice(8,16)}</button>)}
      {!!state.conflicts.length&&<p role="alert">有 {state.conflicts.length} 项需核对，双方内容已保留。</p>}
      {state.conflicts.filter(k=>!k.startsWith('project/')).map(key=><small key={key}>{key==='preferences'?'模板与规则':'试讲记录 '+key.split('/')[1]?.slice(0,8)}</small>)}
      {state.conflicts.filter(k=>k.startsWith('project/')).map(key=><div key={key}>
        {review?.key===key?<div className="cloud-compare">
          <p>本机 · {review.data.local.name}　{differences(review.data.local,review.data.remote)}</p>
          <p>云端 · {review.data.remote.name}　{differences(review.data.remote,review.data.local)}</p>
          {(review.data.settings||review.data.assets)&&<small>{review.data.settings?'项目设置有变化 ':''}{review.data.assets?'素材有变化':''}</small>}
          <div className="cloud-actions"><button disabled={locked} onClick={()=>showReview(undefined)}>取消</button>
          <button disabled={locked} title="本机副本会在下次同步时上传" onClick={()=>void compare(key,review.data.token)}>另存本机副本并采用云端</button></div>
        </div>:<button disabled={locked} onClick={()=>void compare(key)}>对比项目 {key.slice(8,16)}</button>}
      </div>)}
      <div className="cloud-actions">{options}<button className="cloud-primary" disabled={locked} onClick={()=>void run('sync')}>{failure?'重试':'立即同步'}</button></div>
    </div>:<>
      <div className="cloud-fields">
        <label><Icon name="mail"/><input placeholder="坚果云邮箱" aria-label="坚果云邮箱" type="email" autoComplete="off" value={account} disabled={locked} onChange={e=>user(e.target.value)}/></label>
        <label><Icon name="key"/><input type={visible?'text':'password'} aria-label="应用密码" autoComplete="new-password" placeholder="应用密码" value={password} disabled={locked} onChange={e=>secret(e.target.value)}/>
          <button type="button" aria-label={visible?'隐藏密码':'显示密码'} aria-pressed={visible} disabled={locked} onClick={()=>reveal(!visible)}><Icon name={visible?'hidden':'shown'}/></button></label>
        <label title="云端文件夹"><Icon name="file"/><input aria-label="云端文件夹" placeholder="云端文件夹" value={folder} disabled={locked} onChange={e=>dir(e.target.value)}/></label>
      </div>
      <div className="cloud-actions">
        {options}
        <div className="cloud-connect">
          <button disabled={locked||!ready} onClick={()=>void run('test')}>测试连接</button>
          <button className="cloud-primary" disabled={locked||!ready} onClick={()=>void run('connect')}>连接</button>
        </div>
      </div>
    </>}
    <small>同步目录内全部项目{scope==='off'?'，不含试讲':scope==='audio'?'、复盘记录和录音':'和复盘记录'}。{!state?.connected&&'已用同步盘时无需连接。'}</small>
    {error?<p role="alert">{error}</p>:message&&<small role="status">{message}</small>}
  </section>
}
