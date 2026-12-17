import {database,read,save,type Report} from './storage'
import {wave} from './transport'
import type {Snapshot} from './snapshot'

export type Entry={id:string;title:string;date?:number}
type Link={object:string;name:string;type:string}
const prefix=(id:string)=>'pcm:'+id+':'
const range=(id:string)=>IDBKeyRange.bound(prefix(id),prefix(id)+'~')
export async function reportFile(id:string,kind:string){
  const data=await read<File|Link>(id+':'+kind)
  if(!data||data instanceof Blob)return data
  const blob=await read<Blob>('rehearsal:object:'+data.object)
  if(!blob)throw Error('试讲材料缺失')
  return new File([blob],data.name,{type:data.type})
}

// The index, pointers and new objects must commit together, including across windows.
export async function beginReport(r:Report,files:{kind:string;file:File}[],snapshot:Snapshot|undefined,
  notes?:string[],audio?:Blob,entry:Entry={id:r.id,date:Date.now(),title:r.title+' · '+new Date().toLocaleString()}){
  const db=await database
  return new Promise<Entry[]>((resolve,reject)=>{
    const tx=db.transaction('local','readwrite'),store=tx.objectStore('local')
    let entries:Entry[]=[]
    const existing=store.getKey(r.id)
    existing.onsuccess=()=>{if(existing.result!==undefined)tx.abort()}
    const index=store.get('reports')
    index.onsuccess=()=>{
      entries=[entry,...(index.result??[]).filter((e:Entry)=>e.id!==r.id)].sort((a,b)=>(b.date??0)-(a.date??0))
      store.put(entries,'reports')
    }
    for(const {kind,file} of files){
      const object=snapshot?.files.find(f=>f.kind===kind)?.sha256
      if(!object){store.put(file,r.id+':'+kind);continue}
      const key='rehearsal:object:'+object,found=store.getKey(key)
      found.onsuccess=()=>{if(found.result===undefined)store.put(file,key)}
      store.put({object,name:file.name,type:file.type},r.id+':'+kind)
    }
    if(snapshot)store.put(snapshot,r.id+':snapshot')
    if(notes)store.put(notes,r.id+':notes')
    if(audio)store.put(audio,r.id+':audio')
    store.add(r,r.id)
    tx.oncomplete=()=>resolve(entries)
    tx.onabort=()=>reject(tx.error??Error('试讲已存在或保存失败'))
  })
}
async function pcm(id:string){
  const db=await database
  return new Promise<Blob[]>((resolve,reject)=>{
    const req=db.transaction('local').objectStore('local').getAll(range(id))
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
function wav(parts:Blob[]){return wave(parts,parts.reduce((n,b)=>n+b.size,0),16000)}
export async function reportAudio(id:string){
  const audio=await read<Blob>(id+':audio')
  if(audio)return audio
  const parts=await pcm(id)
  if(parts.length)return wav(parts)
  if(!await read(id+':audio-link'))return
  return (await import('./archive')).archivedAudio(id)
}
export function recorder(id:string,warn:(e:unknown)=>void){
  let queue=Promise.resolve(),tail:Blob[]=[],bytes=0,index=0
  const failed=new Map<number,Blob>()
  function flush(){
    if(!bytes)return
    const chunk=new Blob(tail),n=index++
    tail=[];bytes=0
    queue=queue.then(()=>save(prefix(id)+String(n).padStart(10,'0'),chunk)).catch(e=>{
      failed.set(n,chunk)
      if(failed.size===1)warn(e)
    })
  }
  async function preview(){
    flush()
    await queue
    const parts=await pcm(id)
    for(const [n,b] of [...failed].sort(([a],[b])=>a-b))parts.splice(n,0,b)
    return wav(parts)
  }
  return {
    push(data:Blob){tail.push(data);bytes+=data.size;if(bytes>=160000)flush()},
    preview,
    async finish(){
      const audio=await preview()
      const db=await database
      await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('local','readwrite'),store=tx.objectStore('local')
        store.put(audio,id+':audio')
        store.delete(range(id))
        tx.oncomplete=()=>resolve()
        tx.onabort=()=>reject(tx.error??Error('录音合并失败，保留已保存片段'))
      })
      return audio
    }
  }
}

export async function recordingUsage(){
  const db=await database
  return new Promise<{audio:number;files:number;partial:number}>((resolve,reject)=>{
    const tx=db.transaction('local'),store=tx.objectStore('local')
    const totals={audio:0,files:0,partial:0}
    const keys=store.getAllKeys()
    keys.onsuccess=()=>{
      for(const key of keys.result){
        if(typeof key!=='string')continue
        const kind=key.startsWith('pcm:')?'partial':key.endsWith(':audio')?'audio':
          key.startsWith('rehearsal:object:')||/:(deck|reference|original)$/.test(key)?'files':null
        if(!kind)continue
        const req=store.get(key)
        req.onsuccess=()=>{if(req.result instanceof Blob)totals[kind]+=req.result.size}
      }
    }
    tx.oncomplete=()=>resolve(totals)
    tx.onabort=()=>reject(tx.error)
  })
}

// Only remove unreferenced material objects. Orphaned PCM may be the only copy of a recording.
export async function cleanRecordingObjects(){
  const db=await database
  return new Promise<number>((resolve,reject)=>{
    const tx=db.transaction('local','readwrite'),store=tx.objectStore('local')
    const keys=store.getAllKeys(),used=new Set<string>()
    let count=0
    keys.onsuccess=()=>{
      for(const key of keys.result){
        if(typeof key!=='string'||!/:(deck|original|reference)$/.test(key))continue
        const req=store.get(key)
        req.onsuccess=()=>{
          const item=req.result
          if(item instanceof Blob)return
          if(!item||typeof item.object!=='string'){tx.abort();return}
          used.add('rehearsal:object:'+item.object)
        }
      }
      const objects=store.getAllKeys(IDBKeyRange.bound('rehearsal:object:','rehearsal:object:~'))
      objects.onsuccess=()=>{
        for(const key of objects.result){
          if(typeof key==='string'&&/^rehearsal:object:[a-f0-9]{64}$/.test(key)&&!used.has(key)){
            store.delete(key);count++
          }
        }
      }
    }
    tx.oncomplete=()=>resolve(count)
    tx.onabort=()=>reject(tx.error??Error('无法确认试讲材料引用，已取消清理'))
  })
}
