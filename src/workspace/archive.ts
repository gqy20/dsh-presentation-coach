import {checkReport} from './formats'
import {beginReport,reportAudio,reportFile,type Entry} from './recordings'
import {digest,verifySnapshot,type Snapshot} from './snapshot'
import {database,read,save,type Report} from './storage'
import {api} from './transport'

type Attachment={kind:string;hash:string;name:string;type:string}
type Manifest={version:1;id:string;entry:Entry;report:Report;notes?:string[];snapshot?:Snapshot;files:Attachment[]}
type Decision={version:1;id:string;report:string;line:string;at:number;resolved:boolean}
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const route=(action:string,shared=false,kind='',key='')=>'archive?'+new URLSearchParams({action,shared:shared?'1':'0',kind,key})
export const settings=()=>api(route('settings')) as Promise<{enabled:boolean;audio:boolean}>
export const configure=(root:string,enabled:boolean,audio:boolean)=>api(route('configure'),{root,enabled,audio})
async function binary(path:string,data?:Blob){
  const response=await fetch('/dsh-presentation-coach/workspace/'+path,{method:'POST',headers:{'x-presentation-coach':'1'},body:data})
  if(!response.ok)throw Error((await response.json()).error||'归档读取失败')
  return response.arrayBuffer()
}
async function get<T>(shared:boolean,kind:string,id:string){
  return JSON.parse(new TextDecoder().decode(await binary(route('get',shared,kind,id)))) as T
}
async function attach(shared:boolean,kind:string,file:Blob,name:string){
  const bytes=await file.arrayBuffer(),hash=await digest(bytes)
  const bucket=kind==='audio'?'audio':'objects'
  if(!(await api(route('has',shared,bucket,hash))).found)await api(route('put',shared,bucket,hash),bytes)
  return {kind,name,hash,type:file.type}
}
// Explicit projection: material text, prompts, tool traces and model errors stay on this device.
export function portable(r:Report):Report{
  return {id:r.id,title:r.title,studio:r.studio,format:r.format,visits:r.visits,portable:true,
    lines:r.lines.map(({id,text,page,begin,end,question,resolved,replies})=>({id,text,page,begin,end,question,resolved,replies}))}
}
async function publish(m:Manifest,shared:boolean,audio:boolean){
  const {id}=m
  if(!(await api(route('has',shared,'reports',id))).found){
    const files:Attachment[]=[]
    for(const kind of shared?['deck']:['deck','original','reference']){
      const file=await reportFile(id,kind)
      if(file)files.push(await attach(shared,kind,file,file.name))
    }
    if(!files.some(f=>f.kind==='deck'))throw Error('缺少试讲课件')
    const report=shared?portable(m.report):m.report
    await api(route('put',shared,'reports',id),{...m,report,files,snapshot:shared?undefined:m.snapshot})
  }
  if(!audio||(await api(route('has',shared,'tracks',id))).found)return
  let track=await reportAudio(id)
  if(!track)return
  if(shared&&track.type==='audio/wav'&&!(track instanceof File)){
    const bytes=await binary('compress-recording',track)
    track=new Blob([bytes],{type:'audio/ogg'})
  }
  const file=await attach(shared,'audio',track,'recording')
  await api(route('put',shared,'tracks',id),{id,version:1,file})
}
export async function archive(entry:Entry,shared:boolean,audio:boolean){
  const {id}=entry
  const report=await read<Report>(id)
  if(!report||report.interrupted||report.portable)return
  checkReport(report)
  const m:Manifest={version:1,id,entry,report,files:[],notes:await read(id+':notes'),snapshot:await read(id+':snapshot')}
  await publish(m,false,true)
  if(shared)await publish(m,true,audio)
}
async function fetchFile(shared:boolean,f:Attachment){
  if(!/^[a-f0-9]{64}$/.test(f.hash)||typeof f.name!=='string'||typeof f.type!=='string')throw Error('材料信息不完整')
  const bytes=await binary(route('get',shared,f.kind==='audio'?'audio':'objects',f.hash))
  if(await digest(bytes)!==f.hash)throw Error('材料哈希不一致')
  return new File([bytes],f.name,{type:f.type})
}
export async function archivedAudio(id:string){
  const link=await read<{shared:boolean;file:Attachment}>(id+':audio-link')
  if(!link||link.file.kind!=='audio')return
  if(link.shared){
    const opts=await settings()
    if(!opts.enabled||!opts.audio)return
  }
  return fetchFile(link.shared,link.file)
}
async function restore(shared:boolean,id:string,audio:boolean){
  if(!uuid.test(id))throw Error('场次 ID 无效')
  let r=await read<Report>(id)
  if(!r){
    const m=await get<Manifest>(shared,'reports',id)
    if(m.version!==1||m.id!==id||m.entry.id!==id||m.report.id!==id||typeof m.entry.title!=='string'||
      !Array.isArray(m.files)||m.files.length>3||!m.files.some(f=>f.kind==='deck'))throw Error('试讲归档格式无效')
    r=checkReport(m.report)
    if(typeof r.title!=='string'||r.lines.some(l=>typeof l.text!=='string'||typeof l.id!=='string'||!Number.isInteger(l.page)))throw Error('试讲发言无效')
    const files=[]
    for(const f of m.files){
      if(!(shared?['deck']:['deck','reference','original']).includes(f.kind))throw Error('试讲附件无效')
      files.push({kind:f.kind,file:await fetchFile(shared,f)})
    }
    if(!shared&&m.snapshot&&(!await verifySnapshot(m.snapshot,files)||m.snapshot.sha256!==r.snapshot))throw Error('快照校验失败')
    await beginReport(shared?portable(r):r,files,shared?undefined:m.snapshot,m.notes,undefined,m.entry)
  }
  if(audio&&!r.interrupted&&!await hasKey(id+':audio')&&(await api(route('has',shared,'tracks',id))).found){
    const track=await get<{file:Attachment;id:string;version:number}>(shared,'tracks',id)
    if(track.id!==id||track.version!==1||track.file.kind!=='audio')throw Error('音轨记录不匹配')
    if(!/^[a-f0-9]{64}$/.test(track.file.hash))throw Error('音轨哈希无效')
    if(!(await api(route('has',shared,'audio',track.file.hash))).found)throw Error('音频尚未到达')
    await save(id+':audio-link',{shared,file:track.file})
  }
}
async function applyDecision(event:Decision){
  if(!uuid.test(event.report)||!uuid.test(event.id)||event.version!==1||typeof event.resolved!=='boolean'||!Number.isSafeInteger(event.at))throw Error('追问操作无效')
  const db=await database
  let applied=false
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('local','readwrite'),store=tx.objectStore('local')
    const req=store.get(event.report)
    req.onsuccess=()=>{
      const r=req.result as Report|undefined
      const line=r?.lines.find(l=>l.id===event.line)
      if(!line||!r||r.interrupted)return
      applied=true
      const key='decision:'+event.report+':'+event.line
      const latest=store.get(key)
      latest.onsuccess=()=>{
        const prev=latest.result as Decision|undefined
        if(prev&&(prev.at>event.at||prev.at===event.at&&prev.id>=event.id))return
        line.resolved=event.resolved
        if(!line.trace?.some(t=>t.at===event.at&&t.kind==='result')){
          (line.trace??=[]).push({at:event.at,kind:'result',title:event.resolved?'讲者确认解决':'讲者重新打开',
            detail:'人工判断仅改变追问状态，不改变引文核验结果。',snapshot:line.snapshot,ruleSnapshot:line.rules})
        }
        store.put(event,key)
        store.put(r,event.report)
      }
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
  })
  return applied
}
export async function decision(report:string,line:string,resolved:boolean){
  const item:Decision={version:1,id:crypto.randomUUID(),report,line,resolved,at:Date.now()}
  await applyDecision(item)
  await api(route('put',false,'reviews',item.id),item)
  if((await settings()).enabled&&(await api(route('has',true,'reports',report))).found)await api(route('put',true,'reviews',item.id),item)
}
async function hasKey(key:string){
  const db=await database
  return new Promise<boolean>((resolve,reject)=>{
    const req=db.transaction('local').objectStore('local').getKey(key)
    req.onsuccess=()=>resolve(req.result!==undefined)
    req.onerror=()=>reject(req.error)
  })
}
export async function syncRecords(migrate=false){
  const opts=await settings()
  let failed=0,added=0
  const list=async(shared:boolean,kind:string)=>(await api(route('list',shared,kind))).ids as string[]
  if(migrate){
    for(const entry of await read<Entry[]>('reports')??[]){
      try{await archive(entry,opts.enabled,opts.audio)}catch{failed++}
    }
  }
  const known=new Set((await read<Entry[]>('reports')??[]).map(entry=>entry.id))
  for(const shared of opts.enabled?[false,true]:[false]){
    const cached=await read<string[]>('rehearsal:events:'+(shared?'shared':'local'))??[]
    const applied=new Set(cached)
    let restored=false
    for(const id of await list(shared,'reports')){
      try{
        if(!uuid.test(id))throw Error('场次 ID 无效')
        if(known.has(id)&&(shared&&!opts.audio||await hasKey(id+':audio'))&&await hasKey(id))continue
        const exists=await read<Report>(id)
        if(exists&&!!exists.portable!==shared)continue
        await restore(shared,id,!shared||opts.audio)
        if(!exists){added++;restored=true}
      }catch{failed++}
    }
    for(const id of await list(shared,'reviews')){
      if(!migrate&&!restored&&applied.has(id))continue
      try{
        const event=await get<Decision>(shared,'reviews',id)
        if(event.id!==id)throw Error('追问事件不匹配')
        if(await applyDecision(event))applied.add(id)
        if(!shared&&opts.enabled&&migrate&&(await api(route('has',true,'reports',event.report))).found)await api(route('put',true,'reviews',id),event)
      }catch{failed++}
    }
    if(applied.size!==cached.length)await save('rehearsal:events:'+(shared?'shared':'local'),[...applied])
  }
  window.dispatchEvent(new Event('coach-records-changed'))
  return {failed,added}
}
