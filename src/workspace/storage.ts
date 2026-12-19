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
export function speechAt(lines:Line[],position:number){
  let active:Line|undefined
  for(const line of lines)if(line.begin<=position&&(!active||line.begin>=active.begin))active=line
  return active
}
export type Report = { portable?:boolean; studio?:import('../studio/model').Binding; id: string; title: string; lines: Line[]; visits: Visit[]; reveals?:Record<number,{at:number;text:string}[]>; snapshot?: string; format?: number; interrupted?: boolean }
export function stamp(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
}

export const database = new Promise<IDBDatabase>((resolve, reject) => {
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
export async function assetUsage(){
  const db=await database
  return new Promise<{count:number;bytes:number}>((resolve,reject)=>{
    const transaction=db.transaction('local','readonly')
    const cursor=transaction.objectStore('local').openCursor(IDBKeyRange.bound('studio:asset:','studio:asset:~'))
    let count=0,bytes=0
    cursor.onsuccess=()=>{
      const row=cursor.result
      if(!row)return
      count++
      if(typeof row.value==='string')bytes+=row.value.length
      row.continue()
    }
    transaction.oncomplete=()=>resolve({count,bytes})
    transaction.onabort=()=>reject(transaction.error??Error('读取素材失败'))
  })
}
export async function update<T,U>(key:string,index:string,fn:(a:T|undefined,b?:U)=>[T,U],assets?:Map<string,string>){
  const db=await database
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('local','readwrite')
    const store=tx.objectStore('local')
    const record=store.get(key), list=store.get(index)
    list.onsuccess=()=>{
      try{
        const [next,entries]=fn(record.result,list.result)
        putAssets(store,assets)
        store.put(next,key)
        store.put(entries,index)
      }catch(error){reject(error);tx.abort()}
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error??Error('项目保存未完成'))
  })
}
function putAssets(store:IDBObjectStore,assets?:Map<string,string>){
  if(!assets?.size)return
  // Avoid a round trip per image in large decks. Keep both the lookup and writes
  // inside this transaction so a concurrent cleanup cannot invalidate the result.
  if(assets.size>=8&&store.getAllKeys){
    const keys=store.getAllKeys(IDBKeyRange.bound('studio:asset:','studio:asset:~'))
    keys.onsuccess=()=>{
      const known=new Set(keys.result)
      for(const [id,value] of assets)if(!known.has(id))store.put(value,id)
    }
    return
  }
  assets.forEach((value,id)=>{
    const existing=store.getKey?store.getKey(id):store.get(id)
    existing.onsuccess=()=>{if(existing.result===undefined)store.put(value,id)}
  })
}
export async function save(key:string,value:unknown,assets?:Map<string,string>) {
  const db = await database
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('local','readwrite')
    const store=tx.objectStore('local')
    try{putAssets(store,assets);store.put(value,key)}catch(error){tx.abort();reject(error)}
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? Error('本地写入未完成'))
  })
}
export async function cleanAssets(){
  const db=await database
  return new Promise<number>((resolve,reject)=>{
    const transaction=db.transaction('local','readwrite')
    const store=transaction.objectStore('local')
    const used=new Set<string>()
    const keys=store.getAllKeys()
    let count=0
    keys.onsuccess=()=>{
      for(const key of keys.result){
        if(typeof key!=='string'||!key.startsWith('studio:project:')&&!key.startsWith('studio:journal:'))continue
        const request=store.get(key)
        request.onsuccess=()=>{
          const record=request.result
          if(record.format>2){transaction.abort();return}
          const project=key.startsWith('studio:journal:')?{draft:record.draft,versions:[]}:record.data??record
          if(!project?.draft||!Array.isArray(project.versions)){transaction.abort();return}
          for(const deck of [project.draft,...project.versions.map((version:{deck:unknown})=>version.deck)]){
            for(const item of Object.values(deck.assets??{}) as {data:string}[])used.add(item.data)
            for(const page of deck.pages)if(page.picture)used.add(page.picture.data)
          }
        }
      }
      const assets=store.getAllKeys(IDBKeyRange.bound('studio:asset:','studio:asset:~'))
      assets.onsuccess=()=>{
        for(const key of assets.result)if(typeof key==='string'&&/^studio:asset:[a-f0-9]{64}$/.test(key)&&!used.has(key)){
          store.delete(key);count++
        }
      }
    }
    transaction.oncomplete=()=>resolve(count)
    transaction.onabort=()=>reject(transaction.error??Error('无法确认素材引用，已取消清理'))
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
