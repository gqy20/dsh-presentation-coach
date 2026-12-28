import {useEffect,useRef,useState} from 'react'
import {Icon} from '../studio/Tools'
import type {DraftState} from '../studio/useProjectDraft'
import {api} from './transport'
import {status,sync,stages,type Status} from './CloudPanel'
import {createCloudQueue} from './cloud-queue'
import {compactDate} from './display'

type Action='status'|'check'|'sync'
function receipt(s:Status,state?:string){
  const {connected,auto,busy,last,summary}=s
  return JSON.stringify({connected,auto,busy:!!busy,last,conflict:!!s.conflicts?.length||state==='conflict',failed:!!s.failure,state,
    summary:summary&&{uploaded:summary.uploaded,downloaded:summary.downloaded,reused:summary.reused,durationMs:summary.durationMs}})
}
export function useProjectCloud(draft:DraftState,blocked:boolean,settingsOpen:boolean,settings:()=>void){
  const {directory,p,live,current,persisted,savedToDisk}=draft
  const root=directory.current?.root
  const project=root?.kind==='managed'&&root.id===p.id?p.id:undefined
  const path=project?root?.name:undefined
  const [info,show]=useState<Status>(),[working,work]=useState(false),[error,fail]=useState('')
  const [pending,wait]=useState(false)
  const running=useRef(false),version=useRef(0),reads=useRef(0)
  const queue=useRef<ReturnType<typeof createCloudQueue>|undefined>(undefined)
  const paused=blocked||settingsOpen||draft.pendingSave||!!(draft.syncError||draft.incoming||draft.conflict||draft.recovery.length)
  const latest=useRef({paused,info})
  latest.current={paused,info}
  function valid(){
    const d=directory.current
    return !!project&&live.current&&d?.root.kind==='managed'&&d.root.id===project&&d.root.name===path
  }
  async function refresh(){
    if(!valid())return
    const n=++reads.current
    const s=await status(project)
    if(!valid()||n!==reads.current)return
    show(s)
    if(!s.connected||!s.auto){queue.current?.cancel();wait(false)}
    if(!s.connected||(!s.failure&&s.last&&s.last!==latest.current.info?.last))fail('')
  }
  async function perform(action:Action,canAccess:()=>boolean,mode?:'saved'|'periodic'){
    const safe=()=>valid()&&canAccess()&&!latest.current.paused&&current.current===persisted.current&&directory.current?.deck===current.current.draft
    if(!valid()||!canAccess())throw Error('当前项目不可用')
    const s=await status(project)
    if(!valid()||!canAccess())throw Error('关联已变化')
    show(s)
    if(action==='status')return receipt(s)
    if(mode&&(!s.connected||!s.auto)){queue.current?.cancel();wait(false);return receipt(s)}
    if(mode==='periodic'&&(s.range!=='project'||document.hidden||Date.now()-(s.failure?.at??s.last??0)<240000))return receipt(s)
    if(!s.connected)throw Error('请先连接坚果云')
    if(mode&&s.conflicts?.length){wait(false);return receipt(s)}
    if(!safe()||s.busy||running.current)throw Error('请等待本地保存或同步完成')
    if((s.retryAt??0)>Date.now())throw Object.assign(Error('坚果云限流，请稍后再试'),{retryAt:s.retryAt})
    running.current=true;work(true);fail('')
    const start=version.current
    try{
      const {path:base}=await api('project-disk',{action:'settings'})
      const location=await api('project-disk',{action:'locate',id:project})
      if(!base||!path||location.path!==path||!safe())throw Error('项目或目录有变化，请重新检查')
      if(action==='check'){
        const {state}=await api('cloud',{action,project,root:base})
        if(!safe())throw Error('关联已变化')
        return receipt(s,state)
      }
      const result=await sync(base,s,undefined,project,!!mode)
      if(!valid()||!canAccess())throw Error('关联已变化，请检查同步结果')
      show(result)
      if(start===version.current){queue.current?.cancel(project);wait(false)}
      return receipt(result)
    }catch(e){
      if(valid())fail(e instanceof Error?e.message:'坚果云同步失败')
      throw e
    }finally{
      running.current=false;work(false)
      void refresh().catch(()=>{})
    }
  }
  useEffect(()=>{
    show(undefined);fail('');wait(false)
    if(!project)return
    const jobs=createCloudQueue(async id=>{
      if(!valid())return
      await perform('sync',valid,id?'saved':'periodic')
    },{onError:(e,_,retryAt)=>{
      if(valid())fail(retryAt?'稍后重试':e instanceof Error?e.message:'同步失败')
    }})
    queue.current=jobs
    savedToDisk.current=rapid=>{
      if(!valid())return
      version.current++
      const s=latest.current.info
      if(s&&(!s.connected||!s.auto))return
      wait(true);jobs.saved(project,rapid)
    }
    const update=(event:Event)=>{
      const id=(event as CustomEvent).detail
      if(!id||id===project)void refresh().catch(()=>{})
    }
    window.addEventListener('coach-cloud-update',update)
    window.addEventListener('focus',update)
    const first=setTimeout(()=>jobs.periodic(),15000),timer=setInterval(()=>jobs.periodic(),300000)
    return ()=>{
      savedToDisk.current=undefined;reads.current++;jobs.dispose();clearInterval(timer);clearTimeout(first)
      window.removeEventListener('coach-cloud-update',update);window.removeEventListener('focus',update)
    }
  },[project,path])
  useEffect(()=>{if(project&&!settingsOpen)void refresh().catch(()=>fail('无法读取坚果云状态'))},[project,path,settingsOpen])
  const conflict=!!info?.conflicts?.length,failed=!!(error||info?.failure),busy=working||info?.busy
  useEffect(()=>{
    if(!busy||!project)return
    const timer=setInterval(()=>{void refresh().catch(()=>{})},1200)
    return ()=>clearInterval(timer)
  },[busy,project,path])
  const time=info?.last?compactDate(info.last).replace(/^今天 /,''):''
  const label=busy?stages[info?.stage??'']??'同步中':conflict?'核对冲突':failed?error==='稍后重试'?error:'同步失败':pending?'等待同步':time?'上次 '+time:'立即同步'
  const title=busy?label:conflict?'在存储与同步中核对冲突':failed?(error||'同步失败')+' · 点击重试':'同步当前项目到坚果云'+(time?' · 上次同步 '+new Date(info!.last!).toLocaleString():'')
  const button=project&&info?.connected?<button type="button" className="draft-cloud" data-alert={failed||conflict} disabled={paused||busy} title={title} aria-label={conflict?'核对坚果云冲突':'同步当前项目到坚果云'} onClick={()=>{
    if(conflict)settings()
    else void perform('sync',valid).catch(e=>fail(e.message))
  }}><Icon name="cloud" size={15}/><span role="status">{label}</span>{!busy&&!conflict&&<Icon name="reflow" size={13}/>}</button>:null
  return {project,button,cloud:(action:Action,canAccess:()=>boolean)=>perform(action,canAccess)}
}
