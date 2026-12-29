import type {Scope} from './batch'

export type Grant={scope:Scope;ids?:string[];readOnly?:boolean}
type Link={grant:Grant;token?:string;pageId?:string}
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
const uid=/^[a-f0-9-]{36}$/
const page=/^[\w-]{1,80}$/
const scopeKey=(session:string,project:string)=>'ppt-scope:'+JSON.stringify([session,project])
const activeKey=(session:string)=>'ppt-active:'+session
const applyKey=(session:string)=>'ppt-apply:'+session
const projectKey=(session:string)=>'ppt-project:'+session

// The active pointer is written synchronously with a grant. The last viewed
// project can lag it by one effect, or be absent after a quota error.
export function linkedProject(session:string,store?:Store):string|undefined{
  try{
    const active=JSON.parse((store??sessionStorage).getItem(activeKey(session))??'null')
    if(typeof active?.token==='string'&&uid.test(active.token)&&typeof active.project==='string'&&page.test(active.project))return active.project
  }catch{/* No usable link in this tab. */}
}
export function rememberedProject(session:string,store?:Store){
  try{return linkedProject(session,store)??(store??sessionStorage).getItem(projectKey(session))??undefined}
  catch{return undefined}
}
export function rememberProject(session:string,project:string,store?:Store){
  try{(store??sessionStorage).setItem(projectKey(session),project)}catch{/* Keep the live editor usable. */}
}

// Keep only identifiers in this tab. The Host still checks the live target,
// ownership, scope and version; opening a deck never grants access by itself.
export function restoreLink(session:string|undefined,project:string,ids:string[],store?:Store):Link{
  const off:Link={grant:{scope:'all'}}
  if(!session)return off
  try{
    const s=store??sessionStorage
    const item=JSON.parse(s.getItem(scopeKey(session,project))??'null')
    if(!item||!['page','selected','all'].includes(item.scope)||typeof item.readOnly!=='boolean')return off
    const grant:Grant={scope:item.scope,readOnly:item.readOnly}
    if(item.scope==='selected'){
      if(!Array.isArray(item.ids)||item.ids.length>100||!item.ids.every((id:unknown)=>typeof id==='string'&&page.test(id)))return off
      grant.ids=ids.filter(id=>item.ids.includes(id))
      if(!grant.ids.length)return {grant}
    }
    const pageId=ids.includes(item.pageId)?item.pageId:undefined
    if(!pageId&&grant.scope==='page')return {grant}
    const active=JSON.parse(s.getItem(activeKey(session))??'null')
    const token=active?.project===project&&typeof active.token==='string'&&uid.test(active.token)?active.token:undefined
    return {grant,pageId,token}
  }catch{return off}
}

export function storeLink(session:string,project:string,{grant,token,pageId}:Link,store?:Store){
  try{
    const s=store??sessionStorage
    // Fail closed if storage fills up between writes or the user unlinks.
    const key=activeKey(session)
    s.removeItem(key)
    s.setItem(scopeKey(session,project),JSON.stringify({scope:grant.scope,readOnly:!!grant.readOnly,ids:grant.ids,pageId}))
    if(token)s.setItem(key,JSON.stringify({project,token}))
    return true
  }catch{return false}
}

export function restoreAuto(session:string|undefined,store?:Store){
  if(!session)return crypto.randomUUID()
  try{
    const value=(store??sessionStorage).getItem(applyKey(session))
    if(value===null)return linkedProject(session,store)?undefined:crypto.randomUUID()
    return uid.test(value)?value:undefined
  }catch{return undefined}
}
export function storeAuto(session:string|undefined,token:string|undefined,store?:Store){
  if(!session)return
  try{(store??sessionStorage).setItem(applyKey(session),token??'confirm')}
  catch{try{(store??sessionStorage).removeItem(activeKey(session))}catch{ /* unavailable */ }}
}
