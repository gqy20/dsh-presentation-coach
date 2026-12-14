import type { Check, Evidence } from './evidence'
import type { DefinitionId } from './definitions'

export type TraceEvent = {
  at: number
  kind: 'hook' | 'rule' | 'check' | 'result' | 'warning'
  title: string
  detail: string
  definition?: DefinitionId
  ruleSnapshot?: string
  snapshot?: string
}
export type Line = {
  checks?: Check[]
  model?: string
  research?: {session?:string; selection:{provider:string;model:string};reviewer:string;activity:import('./agent').Activity[]}
  snapshot?: string
  rules?: string
  seen?: number[]
  replies?: {lineId:string; page:number; begin:number; quote:string; status:'partial'|'answered'}[]
  resolved?: boolean
  id: string; text: string; page: number; begin: number; end: number; question?: string; result?: string; evidence?: Evidence[]; sourceName?: string; error?: string; trace?: TraceEvent[] }
type Visit = { page: number; at: number }
export type Report = { studio?:import('../studio/model').Binding; id: string; title: string; lines: Line[]; visits: Visit[]; snapshot?: string; format?: number; interrupted?: boolean }
export function stamp(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
}

const database = new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open('presentation-coach-v1', 1)
  req.onupgradeneeded = () => req.result.createObjectStore('local')
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})
export async function read<T>(key: string): Promise<T | undefined> {
  const db = await database
  return new Promise((resolve, reject) => {
    const r = db.transaction('local').objectStore('local').get(key)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}
export async function update<T,U>(key:string,index:string,fn:(a:T|undefined,b?:U)=>[T,U]){
  const db=await database
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('local','readwrite')
    const store=tx.objectStore('local')
    const record=store.get(key), list=store.get(index)
    list.onsuccess=()=>{
      try{
        const [next,entries]=fn(record.result,list.result)
        store.put(next,key)
        store.put(entries,index)
      }catch(error){reject(error);tx.abort()}
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error??Error('项目保存未完成'))
  })
}
export async function save(key: string, value: unknown) {
  const db = await database
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('local','readwrite')
    tx.objectStore('local').put(value, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? Error('本地写入未完成'))
  })
}
export async function remove(key: string) {
  const db = await database
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('local','readwrite')
    tx.objectStore('local').delete(key)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? Error('本地清理未完成'))
  })
}
