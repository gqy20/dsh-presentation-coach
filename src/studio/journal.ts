import {database,read,save} from '../workspace/storage'
import {packPending,pendingKey,sameDeck,unpackPending,type Pending} from '../workspace/formats'
import {hydrate,separate} from './assets'
import type {Deck,Project} from './model'

export type Recovery={key:string;ticket?:string;pending:Pending}
type RecordValue=Pending&{ticket?:string}
const prefix=(id:string)=>'studio:journal:'+id+':'

// Each editor has its own slot. Only delete the exact snapshot that was reviewed or committed.
export async function discard(entry:Recovery){
  const db=await database
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('local','readwrite')
    const store=tx.objectStore('local')
    const request=store.get(entry.key)
    request.onsuccess=()=>{
      const row=request.result as RecordValue|undefined
      if(!row)return
      if(entry.ticket?entry.ticket===row.ticket:!row.ticket&&row.at===entry.pending.at&&row.base===entry.pending.base)
        store.delete(entry.key)
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error??Error('清理恢复记录失败'))
  })
}

export async function recoveryKeys(id:string){
  const db=await database
  const keys=await new Promise<IDBValidKey[]>((resolve,reject)=>{
    const req=db.transaction('local').objectStore('local').getAllKeys(IDBKeyRange.bound(prefix(id),prefix(id)+'~'))
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
  return [...keys.map(String),pendingKey(id)]
}

export async function recoveries(initial:Project,except?:string){
  const found:Recovery[]=[]
  for(const key of await recoveryKeys(initial.id)){
    if(key===except)continue
    const raw=await read<RecordValue>(key)
    const pending=unpackPending(raw)
    if(!pending)continue
    const {draft}=await hydrate({...initial,versions:[],draft:pending.draft},read<string>)
    const entry={key,ticket:raw?.ticket,pending:{...pending,draft}}
    if(sameDeck(draft,initial.draft))await discard(entry)
    else found.push(entry)
  }
  return found.sort((a,b)=>b.pending.at-a.pending.at)
}

export class EditJournal {
  readonly key:string
  private tail=Promise.resolve()
  private serial=0
  private last?:Recovery
  constructor(private id:string){this.key=prefix(id)+crypto.randomUUID()}
  write(base:number,draft:Deck){
    const serial=++this.serial
    const task=this.tail.then(async()=>{
      if(serial!==this.serial)return
      const packed=await separate({id:this.id,revision:base,draft,versions:[]})
      if(serial!==this.serial)return
      const ticket=crypto.randomUUID()
      const pending=packPending(base,packed.project.draft)
      await save(this.key,{...pending,ticket},packed.records)
      this.last={key:this.key,ticket,pending}
    })
    this.tail=task.catch(()=>{})
    return task
  }
  clear(){
    ++this.serial
    const task=this.tail.then(async()=>{
      if(this.last)await discard(this.last)
      this.last=undefined
    })
    this.tail=task.catch(()=>{})
    return task
  }
}
