import type { Source } from './evidence'
import { instructions, promptMeta } from './definitions'

import type { Binding } from '../studio/model'
export type Snapshot = { studio?:Binding; sources:Source[]; files:{name:string;kind:string;sha256:string}[]; rules:string; prompts:typeof instructions; promptVersion?:number; promptHash?:string; sha256:string; version:2 }
export async function digest(bytes:ArrayBuffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
}
export function sourceList(pages:string[],material:string[],pdf:boolean):Source[] {
  const list:Source[]=pages.map((text,i)=>({id:'P'+(i+1),text,page:i+1}))
  let n=0
  for(const [i,text] of material.entries()) {
    for(const section of text.split(/\n\s*\n/)) {
      const clean=section.trim()
      for(let start=0;start<clean.length;start+=5000) {
        list.push({id:'R'+(++n),text:clean.slice(start,start+5000),page:pdf?i+1:undefined})
      }
    }
  }
  return list
}
export async function snapshot(sources:Source[],files:{kind:string;file:File}[],rules:string,studio?:Binding):Promise<Snapshot> {
  const meta=await Promise.all(files.map(async ({kind,file})=>({name:file.name,kind,sha256:await digest(await file.arrayBuffer())})))
  const data={...(studio?{studio}:{}),sources,files:meta,rules,prompts:instructions,
    promptVersion:promptMeta.version,promptHash:promptMeta.hash,version:2 as const}
  return {...data,sha256:await digest(new TextEncoder().encode(JSON.stringify(data)).buffer)}
}
export async function verifySnapshot(s:Snapshot, files:{kind:string;file?:File}[]) {
  const {sha256,...data}=s
  if(sha256!==await digest(new TextEncoder().encode(JSON.stringify(data)).buffer)) return false
  for(const meta of s.files) {
    const file=files.find(f=>f.kind===meta.kind)?.file
    if(!file || await digest(await file.arrayBuffer())!==meta.sha256) return false
  }
  return true
}
