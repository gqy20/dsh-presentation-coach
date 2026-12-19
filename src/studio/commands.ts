import { randomUUID } from 'node:crypto'
import {CoachError,panelProblem} from '../issues'
import type { Deck } from './model'

export type Launch=({kind:'projects'|'examples';query:string}|{kind:'openProject'|'duplicate';source:'projects'|'examples';item:string}|{kind:'open'}|{kind:'templates'}|{kind:'create';localTemplate?:string;deck:Deck;media?:Record<string,string>})&{traceId?:string}
type Work=Launch|{kind:'batch';token:string;exporting?:boolean}
type Pending={id:string;traceId:string;work:Work;claimed:boolean;finish:(error?:Error,status?:string)=>void}

export class Commands {
  private pending=new Map<string,Pending>()
  request(session:string,work:Work,signal:AbortSignal,traceId:string=randomUUID()){
    signal.throwIfAborted()
    if(this.pending.has(session))throw Error('上一份 PPT 操作尚未完成')
    return new Promise<string>((resolve,reject)=>{
      const id=randomUUID()
      const abort=()=>finish(new CoachError('RESULT_UNKNOWN','已中止等待，请检查右栏状态',{next:'check_status'}))
      const timer=setTimeout(()=>finish(!this.pending.get(session)?.claimed?
        new CoachError('PANEL_OFFLINE','右栏未接收操作，请切回 PPT 面板后重试',{next:'correct'}):
        new CoachError('RESULT_UNKNOWN','右栏未回执，请先核对项目状态，勿重复提交',{next:'check_status'})),work.kind==='batch'&&work.exporting?180000:30000)
      const finish=(error?:Error,status?:string)=>{
        clearTimeout(timer)
        signal.removeEventListener('abort',abort)
        this.pending.delete(session)
        if(error)reject(error)
        else resolve(status??'已完成')
      }
      this.pending.set(session,{id,work,traceId,claimed:false,finish})
      signal.addEventListener('abort',abort,{once:true})
    })
  }
  take(session:string,token?:string){
    const entry=this.pending.get(session)
    if(!entry||entry.claimed)return
    const work=entry.work
    if(work.kind==='batch'?token!==work.token:token!==undefined)return
    entry.claimed=true
    return {id:entry.id,...work,traceId:entry.traceId}
  }
  trace(session:string,id:string){
    const entry=this.pending.get(session)
    return entry?.claimed&&entry.id===id?entry.traceId:undefined
  }
  reply(session:string,id:string,error?:string,status?:string,issue?:unknown){
    const entry=this.pending.get(session)
    if(!entry?.claimed||entry.id!==id)return false
    entry.finish(error?panelProblem(issue,error):undefined,status)
    return true
  }
  revoke(session:string){
    const entry=this.pending.get(session)
    if(entry&&!entry.claimed)entry.finish(new CoachError('REF_REVOKED','本轮 PPT 关联已失效',{next:'new_turn'}))
  }
  close(){
    for(const entry of this.pending.values())entry.finish(new CoachError('RESULT_UNKNOWN','插件已卸载',{next:'check_status'}))
  }
}
