import { randomUUID } from 'node:crypto'
import {CoachError,panelProblem} from '../issues'
import type { Deck } from './model'

export type Launch=({kind:'projects'|'examples';query:string}|{kind:'openProject'|'duplicate';source:'projects'|'examples';item:string}|{kind:'open'}|{kind:'templates'}|{kind:'create';localTemplate?:string;deck:Deck;media?:Record<string,string>})&{traceId?:string}
type Work=Launch|{kind:'batch';token:string;exporting?:boolean}|{kind:'cloud';token:string}
type Timings={queueMs?:number;ackMs?:number}
type Pending={id:string;traceId:string;work:Work;claimed:boolean;since:number;timings?:Timings;finish:(error?:Error,status?:string)=>void}

export class Commands {
  private pending=new Map<string,Pending>()
  hasPending(session:string){return this.pending.has(session)}
  private listeners=new Set<{session:string;token?:string;finish:(ready:boolean)=>void}>()
  notify(session:string,token?:string){
    for(const listener of this.listeners){
      if(listener.session===session&&listener.token===token)listener.finish(true)
    }
  }
  // A disconnected listener must never consume a command. Only take() claims it.
  wait(session:string,token:string|undefined,signal:AbortSignal){
    if(signal.aborted)return Promise.resolve(false)
    if(this.available(session,token))return Promise.resolve(true)
    if(this.listeners.size>=64)throw Error('等待连接过多')
    return new Promise<boolean>(resolve=>{
      const abort=()=>listener.finish(false)
      const timer=setTimeout(abort,4000)
      const listener={session,token,finish:(ready:boolean)=>{
        clearTimeout(timer)
        this.listeners.delete(listener)
        signal.removeEventListener('abort',abort)
        resolve(ready)
      }}
      this.listeners.add(listener)
      signal.addEventListener('abort',abort,{once:true})
    })
  }
  request(session:string,work:Work,signal:AbortSignal,traceId:string=randomUUID(),timings?:Timings){
    signal.throwIfAborted()
    if(this.pending.has(session))throw Error('上一份 PPT 操作尚未完成')
    return new Promise<string>((resolve,reject)=>{
      const id=randomUUID()
      const abort=()=>finish(new CoachError('RESULT_UNKNOWN','已中止等待，请检查右栏状态',{next:'check_status'}))
      const timer=setTimeout(()=>finish(!this.pending.get(session)?.claimed?
        new CoachError('PANEL_OFFLINE','右栏未接收操作，请切回 PPT 面板后重试',{next:'correct'}):
        new CoachError('RESULT_UNKNOWN','右栏未回执，请先核对项目状态，勿重复提交',{next:'check_status'})),work.kind==='cloud'||work.kind==='batch'&&work.exporting?180000:30000)
      const finish=(error?:Error,status?:string)=>{
        clearTimeout(timer)
        signal.removeEventListener('abort',abort)
        this.pending.delete(session)
        if(error)reject(error)
        else resolve(status??'已完成')
      }
      this.pending.set(session,{id,work,traceId,claimed:false,finish,since:performance.now(),timings})
      signal.addEventListener('abort',abort,{once:true})
      this.notify(session,'token' in work?work.token:undefined)
    })
  }
  private available(session:string,token?:string){
    const entry=this.pending.get(session)
    if(!entry||entry.claimed)return
    const work=entry.work
    if(('token' in work?work.token:undefined)!==token)return
    return entry
  }
  take(session:string,token?:string){
    const entry=this.available(session,token)
    if(!entry)return
    const work=entry.work
    entry.claimed=true
    if(entry.timings){
      const now=performance.now()
      entry.timings.queueMs=now-entry.since
      entry.since=now
    }
    return {id:entry.id,...work,traceId:entry.traceId}
  }
  trace(session:string,id:string){
    const entry=this.pending.get(session)
    return entry?.claimed&&entry.id===id?entry.traceId:undefined
  }
  reply(session:string,id:string,error?:string,status?:string,issue?:unknown){
    const entry=this.pending.get(session)
    if(!entry?.claimed||entry.id!==id)return false
    if(entry.timings)entry.timings.ackMs=performance.now()-entry.since
    if(error&&entry.work.kind==='cloud')entry.finish(new CoachError('CLOUD_FAILED','请在设置中核对坚果云连接和当前项目状态，勿重复提交',{next:'check_status'}))
    else entry.finish(error?panelProblem(issue,error):undefined,status)
    return true
  }
  revoke(session:string){
    const entry=this.pending.get(session)
    if(entry&&!entry.claimed)entry.finish(new CoachError('REF_REVOKED','本轮 PPT 关联已失效',{next:'new_turn'}))
  }
  close(){
    for(const listener of this.listeners)listener.finish(false)
    for(const entry of this.pending.values())entry.finish(new CoachError('RESULT_UNKNOWN','插件已卸载',{next:'check_status'}))
  }
}
