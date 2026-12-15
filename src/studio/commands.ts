import { randomUUID } from 'node:crypto'
import type { Deck } from './model'

export type Launch={kind:'open'}|{kind:'create';deck:Deck;media?:Record<string,string>}
type Work=Launch|{kind:'batch';token:string;exporting?:boolean}
type Pending={id:string;work:Work;claimed:boolean;finish:(error?:string,status?:string)=>void}

export class Commands {
  private pending=new Map<string,Pending>()
  request(session:string,work:Work,signal:AbortSignal){
    signal.throwIfAborted()
    if(this.pending.has(session))throw Error('上一份 PPT 操作尚未完成')
    return new Promise<string>((resolve,reject)=>{
      const id=randomUUID()
      const abort=()=>finish('已中止等待，请检查右栏状态')
      const timer=setTimeout(()=>finish('右栏未回执，请先核对项目状态，勿重复提交'),work.kind==='batch'&&work.exporting?180000:30000)
      const finish=(error?:string,status?:string)=>{
        clearTimeout(timer)
        signal.removeEventListener('abort',abort)
        this.pending.delete(session)
        if(error)reject(Error(error))
        else resolve(status??'已完成')
      }
      this.pending.set(session,{id,work,claimed:false,finish})
      signal.addEventListener('abort',abort,{once:true})
    })
  }
  take(session:string,token?:string){
    const entry=this.pending.get(session)
    if(!entry||entry.claimed)return
    const work=entry.work
    if(work.kind==='batch'?token!==work.token:token!==undefined)return
    entry.claimed=true
    return {id:entry.id,...work}
  }
  reply(session:string,id:string,error?:string,status?:string){
    const entry=this.pending.get(session)
    if(!entry?.claimed||entry.id!==id)return false
    entry.finish(error,status)
    return true
  }
  revoke(session:string){
    const entry=this.pending.get(session)
    if(entry&&!entry.claimed)entry.finish('本轮 PPT 关联已失效')
  }
  close(){
    for(const entry of this.pending.values())entry.finish('插件已卸载')
  }
}
