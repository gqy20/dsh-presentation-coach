import {useEffect,useState} from 'react'
import {api} from './transport'
import {read,save} from './storage'
import {readPersonal,parsePersonal,storePersonal} from '../studio/templates'
import {discoverProjects} from '../studio/managed'
import {syncRecords} from './archive'

type Status={connected:boolean;account:string;folder:string;auto:boolean;personal:boolean;last?:number;upload:number;download:number;size:number;conflicts:string[]}
const status=():Promise<Status>=>api('cloud',{action:'status'})
const mib=(n:number)=>n<1000000?Math.ceil(n/1000)+' KB':(n/1000000).toFixed(1)+' MB'
async function profile(){
  const templates=readPersonal(),rules=await read<string>('followup-rule')
  return JSON.stringify({templates:templates.length?templates:undefined,rules:rules||undefined})
}
let current:Promise<Status>|undefined
async function transfer(root:string,s:Status){
  const preferences=s.personal?await profile():undefined
  const res=await api('cloud',{action:'sync',root,preferences})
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
function sync(root:string,s:Status){
  return current??=transfer(root,s).finally(()=>{current=undefined})
}
export function useCloudSync(locked:boolean,warn:(message:string)=>void){
  useEffect(()=>{
    if(locked)return
    let alive=true
    const run=async()=>{
      if(!alive||document.hidden||current)return
      try{
        const s=await status()
        if(!alive||!s.connected||!s.auto||Date.now()-(s.last??0)<240000)return
        const {path}=await api('project-disk',{action:'settings'})
        if(!alive)return
        const result=await sync(path,s)
        if(result.conflicts.length)warn('有文件在两台设备上都改过，请在存储与同步中查看')
      }catch(e){if(alive)warn(e instanceof Error?e.message:'坚果云同步失败')}
    }
    const timer=setInterval(run,300000)
    const first=setTimeout(run,15000)
    return ()=>{alive=false;clearTimeout(first);clearInterval(timer)}
  },[locked])
}
export function CloudPanel({root,disabled,scope}:{root:string;disabled:boolean;scope:string}){
  const [state,set]=useState<Status>()
  const [account,user]=useState(''),[password,secret]=useState(''),[folder,dir]=useState('PresentationCoach')
  const [auto,periodic]=useState(false),[personal,include]=useState(false)
  const [busy,wait]=useState(false),[error,fail]=useState(''),[message,notice]=useState('')
  useEffect(()=>{
    let live=true
    secret('');set(undefined);fail('');notice('')
    void status().then(s=>{
      if(!live)return
      set(s);user(s.account??'');dir(s.folder||'PresentationCoach');periodic(!!s.auto);include(!!s.personal)
    }).catch(()=>{if(live)fail('无法读取坚果云设置')})
    return ()=>{live=false}
  },[root])
  async function change(nextAuto:boolean,nextPersonal:boolean){
    if(state?.connected){
      wait(true);fail('');notice('')
      try{set(await api('cloud',{action:'options',auto:nextAuto,personal:nextPersonal,root}))}
      catch(e){fail(e instanceof Error?e.message:'设置未保存');return}
      finally{wait(false)}
    }
    periodic(nextAuto);include(nextPersonal)
  }
  const options=<>
    <button title={auto?'每 5 分钟同步，点击关闭':'点击开启每 5 分钟同步'} aria-pressed={auto} disabled={disabled||busy} onClick={()=>void change(!auto,personal)}>自动同步</button>
    <button aria-pressed={personal} disabled={disabled||busy} onClick={()=>void change(auto,!personal)}>模板与追问规则</button>
  </>
  async function run(action:string){
    fail('');notice('');wait(true)
    try{
      if(action==='sync'&&state){
        const result=await sync(root,state)
        set(result)
        if(!result.conflicts.length)notice('同步完成')
      }else if(action==='disconnect'){
        await api('cloud',{action})
        set(await status());secret('');user('');periodic(false);include(false)
        notice('已断开，保留本机和云端文件')
      }else{
        const result=await api('cloud',{action,root,account,password,folder,auto,personal})
        if(result.tested)notice('账号验证成功，未上传文件')
        else{set(result);secret('');notice('已连接')}
      }
    }catch(e){fail(e instanceof Error?e.message:'请检查网络和应用密码')}
    finally{wait(false)}
  }
  const ready=account.trim()&&password&&folder.trim()
  const locked=disabled||busy
  return <section aria-label="坚果云" className="coach-cloud">
    <div className="cloud-head"><strong>坚果云</strong>
      <span className="cloud-state" data-tone={error||state?.conflicts?.length?'warn':state?.connected?'ok':'idle'}>
        {busy?'处理中':error?'需要检查':state?.conflicts?.length?'有冲突':state?.connected?'已连接':'未连接'}</span>
      {state?.connected?<button disabled={locked} onClick={()=>void run('disconnect')}>断开连接</button>:
        <a href="https://help.jianguoyun.com/?p=2064" target="_blank" rel="noreferrer">获取应用密码</a>}
    </div>
    {state?.connected?<div className="cloud-linked">
      <div>{state.account} · /{state.folder}</div>
      <small>{state.last?'上次同步 '+new Date(state.last).toLocaleString():'尚未同步'} · {state.auto?'每 5 分钟同步':'手动同步'}</small>
      {!!state.last&&<small>项目库 {mib(state.size)}　累计上传 {mib(state.upload)}　下载 {mib(state.download)}</small>}
      {!!state.conflicts.length&&<p role="alert">两端都有修改，已保留双方。请核对 {state.conflicts.map(k=>k==='preferences'?'模板与规则':k.split('/')[1]?.slice(0,8)).join('、')}</p>}
      <div className="cloud-actions">{options}<button className="cloud-primary" disabled={locked} onClick={()=>void run('sync')}>立即同步</button></div>
    </div>:<>
      <div className="cloud-fields">
        <label>邮箱<input placeholder="坚果云账号" type="email" autoComplete="off" value={account} disabled={locked} onChange={e=>user(e.target.value)}/></label>
        <label>应用密码<input type="password" autoComplete="new-password" placeholder="请勿使用登录密码" value={password} disabled={locked} onChange={e=>secret(e.target.value)}/></label>
        <label>云端文件夹<input value={folder} disabled={locked} onChange={e=>dir(e.target.value)}/></label>
      </div>
      <div className="cloud-actions">
        {options}
        <div className="cloud-connect">
          <button disabled={locked||!ready} onClick={()=>void run('test')}>测试连接</button>
          <button className="cloud-primary" disabled={locked||!ready} onClick={()=>void run('connect')}>连接</button>
        </div>
      </div>
    </>}
    <small>同步所有托管项目{scope==='off'?'，不含试讲':scope==='audio'?'、复盘记录和录音':'和复盘记录'}。{!state?.connected&&'已用同步盘则无需连接。'}</small>
    {error?<p role="alert">{error}</p>:message&&<small role="status">{message}</small>}
  </section>
}
