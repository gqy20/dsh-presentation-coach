import {existsSync} from 'node:fs'
import {defaultViewing,viewingScale,type Viewing} from './viewing'
import {setTimeout as delay} from 'node:timers/promises'
import {join,delimiter} from 'node:path'
import {arrangeGraphs,autoGraph} from './diagram-auto'
import {canvasOf,canvasRefs} from './canvas'
import { createHash, randomUUID } from 'node:crypto'
import {CoachError,problem} from '../issues'
import { editableKeys,textOf,type Editable,checkedPage, blank, heading, localEdit, sectionPattern, type Page } from './model'
import {checkBox,type Reference} from './elements'
import {palettes} from './geometry'
import { layout } from './layout'
import { Commands } from './commands'
import {canRebase} from './studio-merge'
import {consistencySpec} from './consistency-spec'
import {categories} from './batch'
import {designPass} from './design-pass'
import {briefCreation,prepareCreation} from './brief'
import {systems} from './systems'
import {chartTypes,intents,highlights} from './chart-options'
import {operationLabels} from './design-operations'
import {choicePage,type DesignChoice} from './design-comparison'
import {elementFields,diagramFrames,supports} from './element-contract'
import { batchMedia,fromWorkspace, type WorkspaceFiles } from './workspace-files'
import {courseMetadata,type Course} from './course'
import { imageLimits } from './media'
import { batchRefs,allowed, checkDeck, createDeck, expandBatch, validateBatch, type Access, type Snapshot, type Batch } from './batch'

import {designOf,designTopics,visualRules,type Design} from './design'
import {normalizeDesignPreferences,type DesignPreferences} from '../workspace/design-preferences'
import {canvasCapabilities,helpTopics,studioHelp} from './design-help'
export type {Editable} from './model'
export type Selection={
  personalDesign?:DesignPreferences
  cloudEnabled?:boolean
  readOnly?:boolean;visualRevision?:string
  canvas?:Page['canvas']
  references?:Reference[]
  project:string; revision:string; pageId:string; index:number; total:number; section:string
  name:string; page:Editable; hasPicture:boolean; source:string; sectionName?:string
  remarks?:string; candidate?:Editable[]; autoApply?:string; feedback?:boolean
  clip?:string; course?:Course; design?:Design; scope?:Access['scope']; snapshots?:Snapshot[]; theme?:string; footer?:string
}
export type Suggestion=Pick<Selection,'project'|'revision'|'pageId'|'index'> & {
  cloud?:'status'|'check'|'sync'
  grid?:{numbers:number[];columns:number}
  review?:boolean
  story?:boolean;rehearsal?:boolean
  viewing?:Viewing
  choices?:DesignChoice[]
  taskId?:string
  cursor:number; traceId?:string; media?:Record<string,string>; pages:Editable[]; reason:string; autoApply?:string
  auditFormat?:'pptx'|'pdf'|'both'; elementOffset?:number; auditPages?:number[]; previewPage?:number; compact?:boolean; format?:'pptx'|'pdf'|'both'; batch?:import('./batch').Batch; receipt?:string; access?:Access
}
type Focus={suspended?:boolean;consumed?:string[];sessionId:string;token:string;target:Selection;expires:number;grantId:string}
type Turn=Focus & {taskId:string;read:boolean; submitted:boolean;failed?:Batch;result?:'saved'|'pending'|'unknown'|'submitted'}
type QueuedFocus=Focus & {saving?:Turn;sender?:WeakRef<Agent>}
type Message={id:string; source:{kind:string;principal?:unknown};content:unknown[]}
import { sessionOf, type AgentIdentity as Agent } from '../workspace/session-id'
import { promptText } from '../prompts'
type Event={agent:Agent; message:Message}
type Decision={kind:'enter';messages:Message[]}|{kind:'reject'}
type Execution={agent?:Agent;signal:AbortSignal}
type Logger={
  debug(category:string,message:string,fields?:Record<string,unknown>):void
  info(category:string,message:string,fields?:Record<string,unknown>):void
  warn(category:string,message:string,fields?:Record<string,unknown>):void
  error(category:string,message:string,fields?:Record<string,unknown>):void
  child(fields:Record<string,unknown>):Logger
}
function sessionTag(value:unknown){
  return typeof value==='string'&&value?createHash('sha256').update(value).digest('hex').slice(0,12):undefined
}
export interface ConversationHost{
  agents?:{get?:(id:string)=>unknown}
  on(event:'agent/status',fn:(ev:{agent:Agent;status:string})=>void):unknown
  on(event:'agent/inbox/inserted'|'agent/inbox/discarded',fn:(ev:Event)=>void):unknown
  on(event:'agent/pre-step',fn:(ev:{agent:Agent;messages:Message[]},next:()=>Promise<Decision>)=>Promise<Decision>):unknown
  tools:{register(tool:SlideBridge['tool']):unknown;guard(fn:SlideBridge['guard']):unknown}
}
const reasons={REF_EXPIRED:'引用已过期，先用 status 恢复',REF_MISSING:'先用 status 查询当前关联',REF_REVOKED:'关联已解除或已切换项目',REF_SUPERSEDED:'请用 status 查询最新引用',REVISION_CONFLICT:'稿件已有改动，请先读取最新内容再调整',SCOPE_CHANGED:'授权范围已变化，请核对当前关联',PANEL_OFFLINE:'右栏暂时离线，恢复后用 status 继续'}
type Reason=keyof typeof reasons
function officeEnvironment(){
  const windows=process.platform==='win32'
  const roots=[process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter((v):v is string=>!!v)
  const dirs=(process.env.PATH??'').split(delimiter).filter(Boolean)
  const installed=(binary:string,locations:(string|undefined)[])=>[...locations,...dirs.map(dir=>join(dir,binary))]
    .some(path=>path&&existsSync(path))?'detected':'unknown'
  return {platform:process.platform,playbackVerified:false,
    powerpoint:installed(windows?'POWERPNT.EXE':'powerpnt',['/Applications/Microsoft PowerPoint.app',...roots.map(root=>join(root,'Microsoft Office/root/Office16/POWERPNT.EXE'))]),
    wps:installed(windows?'wpp.exe':'wpp',['/Applications/wpsoffice.app',...roots.map(root=>join(root,'Kingsoft/WPS Office/office6/wpp.exe'))]),
    libreoffice:installed(windows?'soffice.exe':'soffice',[process.env.LIBREOFFICE_PATH,'/Applications/LibreOffice.app','/usr/bin/libreoffice',...roots.map(root=>join(root,'LibreOffice/program/soffice.exe'))])}
}
const libraryActions=['projects','examples','openProject','duplicate']
const actions=[...libraryActions,'audit','capabilities','elements','templates','rules','status','help','open','create','context','outline','read','styles','preview','batch','export','cloud','edit','propose']
const cloudGrants=new WeakSet<Turn>()
// Only an explicit, standalone request from the actual sender grants one transfer.
function requestsSync(message:Message){
  const part=message.content?.[0] as {type?:string;text?:string}|undefined
  if(message.content?.length!==1||part?.type!=='text'||typeof part.text!=='string'||part.text.length>160)return false
  const text=part.text.trim()
  return /^(?:请|麻烦)?(?:帮我)?(?:现在|立即|马上)?(?:(?:把|将)?(?:刚才修改的|刚改的|当前的?|这份|这个|本)?(?:ppt|项目|演示稿|整稿|文稿)?同步(?:一下)?(?:到|至)?坚果云|同步(?:一下)?(?:当前|这份|这个|本)(?:ppt|项目|演示稿|整稿|文稿)(?:到|至)坚果云)[吧。！!]*$/i.test(text.replace(/ /g,''))||
    /^(?:please )?sync (?:the |this |my )?(?:current )?(?:deck|presentation|ppt|project) (?:to|with) (?:jianguoyun|nutstore)[.!]?$/i.test(text)
}
function cloudReceipt(reply:string){
  const data=JSON.parse(reply),result:Record<string,unknown>={}
  for(const key of ['connected','auto','busy','conflict','failed'])if(typeof data?.[key]==='boolean')result[key]=data[key]
  if(result.connected===undefined)throw new CoachError('RESULT_UNKNOWN','未收到有效的坚果云状态，请核对后再操作',{next:'check_status'})
  if(Number.isSafeInteger(data.last)&&data.last>=0)result.last=data.last
  if(['same','local','remote','conflict','missing'].includes(data.state))result.state=data.state
  const counts=['uploaded','downloaded','reused','durationMs']
  if(counts.every(k=>Number.isSafeInteger(data.summary?.[k])&&data.summary[k]>=0))result.summary=Object.fromEntries(counts.map(k=>[k,data.summary[k]]))
  return JSON.stringify(result)
}
function parsePayload(payload:string){
  try{return JSON.parse(payload)}catch{throw new CoachError('INVALID_JSON','请检查 payload 的 JSON 格式',{field:'payload'})}
}
const readable=[...editableKeys,'section','sectionName','source','hasPicture','course','clip','canvas']
type Prepared={id:string;revision:string;scope:string;grantId:string;expires:number;batch:Batch;media?:Record<string,string>;single?:number}
// Ownership follows the actual turn object. A new turn, even in the same project, cannot replay it.
const previews=new WeakMap<Turn,Prepared[]>()
const changedPages=new WeakMap<Turn,{base:string;numbers:number[]}>()
function nameOfSection(value:unknown){return typeof value==='string'?value.slice(0,64):undefined}
function sameGrant(previous:Selection,current:Selection){
  return previous.project===current.project&&previous.revision===current.revision&&previous.scope===current.scope&&
    previous.snapshots?.map(row=>row.number).join()===current.snapshots?.map(row=>row.number).join()
}
function scopeKey(s:Selection){
  return JSON.stringify([s.project,s.scope,!!s.readOnly,s.autoApply,s.scope==='selected'?s.snapshots?.map(r=>r.pageId??r.number).sort():s.scope==='page'?s.pageId:null])
}
// Across a plugin hot reload retain only a fingerprint, never a ref, slide or agent.
// The same live Agent object AND the same panel grant are needed for recovery.
const stampKey=Symbol.for('@gqy20/presentation-coach/turn-v1')
type Stamp={fingerprint:string;taskId:string;blocked:boolean}
const stamps:WeakMap<Agent,Stamp>=((globalThis as typeof globalThis & {[stampKey]?:WeakMap<Agent,Stamp>})[stampKey]??=new WeakMap())
const fingerprint=(f:Focus)=>createHash('sha256').update(JSON.stringify([f.sessionId,f.token,scopeKey(f.target)])).digest('hex')
function optionalId(v:unknown){
  if(v===undefined)return undefined
  if(typeof v!=='string'||!/^[-\w]{1,100}$/.test(v))throw Error('授权页面标识无效')
  return v
}
function editable(data:unknown):Editable {
  const page=checkedPage(data,blank())
  const seconds=(data as Page).seconds
  if(!Number.isInteger(seconds)||seconds<1||seconds>3600)throw new CoachError('INVALID_DURATION','预计秒数无效',{field:'seconds',allowed:[1,3600]})
  return {...textOf(page),title:heading(page.title).title,seconds}
}
function validateTarget(t:Selection):Selection {
  if(!t || ![t.project,t.pageId,t.revision].every(v=>typeof v==='string' && /^[\w-]{1,80}$/.test(v))
    || !Number.isInteger(t.index)||!Number.isInteger(t.total)||t.index<0||t.index>=t.total||t.total>100
    || !sectionPattern.test(t.section)||typeof t.name!=='string'||typeof t.source!=='string')throw Error('页面引用无效')
  const scope=t.scope??'page'
  if(!['page','selected','all'].includes(scope))throw Error('无效授权范围')
  let snapshots:Snapshot[]|undefined
  if(scope!=='page'){
    const rows=t.snapshots
    if(!Array.isArray(rows)||!rows.length||rows.length>t.total||
      (scope==='all'&&rows.length!==t.total)||new Set(rows.map(row=>row.number)).size!==rows.length||
      !rows.some(row=>row.number===t.index+1))throw Error('页面授权不完整')
    snapshots=rows.map(row=>{
      if(!Number.isInteger(row.number)||row.number<1||row.number>t.total||!sectionPattern.test(row.section)||
        typeof row.source!=='string'||row.source.length>500)throw Error('授权页面无效')
      return {...editable(row),sectionName:nameOfSection(row.sectionName),pageId:optionalId(row.pageId),visualRevision:optionalId(row.visualRevision),clip:row.clip,...(row.canvas&&{canvas:canvasOf(row.canvas)}),...(row.course&&{course:courseMetadata(row.course)}),number:row.number,section:row.section,source:row.source,hasPicture:!!row.hasPicture}
    })
  }
  if(t.references!==undefined){
    if(!Array.isArray(t.references)||t.references.length>8||JSON.stringify(t.references).length>4000000)throw Error('引用过多')
    for(const reference of t.references){
      if(reference.key!==undefined&&(typeof reference.key!=='string'||!/^[a-f0-9-]{36}$/.test(reference.key)))throw Error('引用编号无效')
      checkBox(reference.box)
      if(!Number.isInteger(reference.number)||reference.number<1||reference.number>t.total||!Array.isArray(reference.elements)||
        reference.shot!==undefined&&(typeof reference.shot!=='string'||!/^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(reference.shot)))throw Error('选区无效')
    }
  }
  return {personalDesign:normalizeDesignPreferences(t.personalDesign),references:t.references,sectionName:nameOfSection(t.sectionName),project:t.project,revision:t.revision,pageId:t.pageId,index:t.index,total:t.total,scope,snapshots,design:t.design&&designOf(t.design),theme:t.theme,footer:t.footer,
    clip:t.clip,...(t.canvas&&{canvas:canvasOf(t.canvas)}),name:t.name.slice(0,120),section:t.section,page:editable(t.page),...(t.course&&{course:courseMetadata(t.course)}),source:t.source.slice(0,500),
    hasPicture:!!t.hasPicture,remarks:typeof t.remarks==='string'?t.remarks.slice(0,5000):undefined,
    candidate:t.candidate?.slice(0,2).map(editable),
    cloudEnabled:t.cloudEnabled===true,readOnly:!!t.readOnly,visualRevision:optionalId(t.visualRevision),
    autoApply:!t.readOnly&&typeof t.autoApply==='string'&&/^[a-f0-9-]{36}$/.test(t.autoApply)?t.autoApply:undefined,
    feedback:!!t.feedback}
}

export class SlideBridge {
  vision?:{llm:{resolveModelInfo:(provider:string,model:string)=>Promise<{inputModalities?:string[]}>};attachments:{saveImages:(images:{data:Uint8Array;mediaType:string;name:string}[])=>Promise<unknown[]>}}
  workspace?:WorkspaceFiles
  readonly commands=new Commands()
  projections?:unknown
  private launchTurns=new Map<string,{explicitChart?:boolean;expires:number;created:boolean;restored?:boolean;waiting?:Turn;library?:Map<string,{source:'projects'|'examples';item:string}>;agent:WeakRef<Agent & {status?:string}>}>()
  private active=new Map<string,Focus>()
  private queue=new Map<string,QueuedFocus>()
  private turns=new Map<string,Turn>()
  private answers=new Map<string,Suggestion>()
  private retired=new Map<string,{session:string;reason:Reason;until:number}>()
  private failures=new Map<string,{session:string;code:string}>()
  private registry?:ConversationHost['agents']
  private readonly revoked=new Set<string>()
  private owner(id:string){return this.launchTurns.get(id)?.agent.deref()}
  // Only an automatic save in this exact grant can bridge a revision change.
  // A manually edited revision or a different panel must not mint a new ref.
  private saving(id:string,agent:Agent,f:Focus){
    if(f.target.scope==='selected'&&f.target.snapshots?.some(row=>!row.pageId))return
    if(this.owner(id)!==agent)return
    const ref=this.latest(id,agent),turn=ref?this.turns.get(ref):this.launchTurns.get(id)?.waiting
    if(turn?.submitted&&turn.target.autoApply&&turn.grantId===f.grantId&&
      (turn.result==='unknown'||turn.result==='saved'&&turn.target.revision===f.target.revision))return turn
  }
  private stamp(t:Turn,blocked:boolean){
    const agent=this.owner(t.sessionId)
    if(agent&&this.active.get(t.sessionId)?.token===t.token&&[...this.turns.values()].includes(t))
      stamps.set(agent,{fingerprint:fingerprint(t),taskId:t.taskId,blocked})
  }
  private restore(id:string,agent:Agent|undefined){
    const live=this.active.get(id),saved=agent&&stamps.get(agent)
    const launch=this.launchTurns.get(id)
    if(launch?.waiting){
      const old=launch.waiting
      if(!agent||launch.agent.deref()!==agent||launch.created||!live||live.suspended||live.grantId!==old.grantId||
        this.registry?.get&&this.registry.get(id)!==agent||this.latest(id,agent)||this.commands.hasPending(id)||
        old.result==='saved'&&live.target.revision===old.target.revision)return
      // Unknown or pending receipts remain read-only even after a panel refresh.
      const blocked=old.result!=='saved'
      const turn:Turn={...live,target:{...live.target,references:undefined},read:false,submitted:blocked,
        result:blocked?'unknown':undefined,expires:Date.now()+300000,taskId:randomUUID()}
      launch.waiting=undefined
      this.turns.set(randomUUID(),turn)
      this.stamp(turn,blocked)
      return
    }
    if(!agent||!live||live.suspended||!saved||saved.fingerprint!==fingerprint(live)||
      this.registry?.get?.(id)!==agent||(agent as Agent&{status?:string}).status!=='running'||
      launch&&(launch.agent.deref()!==agent||launch.created)||this.latest(id,agent))return
    const expires=Date.now()+300000
    if(!launch)this.launchTurns.set(id,{agent:new WeakRef(agent),expires,created:false,restored:true})
    this.turns.set(randomUUID(),{...live,target:{...live.target,references:undefined},read:false,submitted:saved.blocked,
      result:saved.blocked?'unknown':undefined,expires,taskId:saved.taskId})
  }
  private remember(session:string|undefined,traceId:string,code:string){
    if(!session)return
    this.failures.set(traceId,{session,code})
    if(this.failures.size>128)this.failures.delete(this.failures.keys().next().value!)
  }
  feedbackContext(session:string,traceId:string){
    const failure=this.failures.get(traceId)
    if(failure?.session===session)return failure.code
  }
  private retire(session:string,reason:Reason){
    for(const [ref,turn] of this.turns)if(turn.sessionId===session){
      this.turns.delete(ref)
      this.retired.set(ref,{session,reason,until:Date.now()+600000})
      if(this.retired.size>128)this.retired.delete(this.retired.keys().next().value!)
    }
  }
  private invalid(session:string|undefined,ref?:string){
    const old=ref?this.retired.get(ref):undefined
    const code=!ref?'REF_MISSING':old&&old.session===session?old.reason:'REF_EXPIRED'
    return new CoachError(code,reasons[code],{next:code==='REF_REVOKED'?'stop':'check_status'})
  }
  private sequence=0
  private readonly instance=randomUUID()
  // A missed heartbeat drops access immediately. Keep a short-lived hint only,
  // never a slide snapshot or permission to execute against an absent panel.
  private reconnecting=new Map<string,{token:string;until:number}>()
  constructor(private readonly log?:Logger){}
  private prune(){
    const now=Date.now()
    for(const [ref,item] of this.retired)if(item.until<=now)this.retired.delete(ref)
    for(const [id,item] of this.reconnecting)if(item.until<=now)this.reconnecting.delete(id)
    for(const [session,turn] of this.launchTurns){
      if(turn.agent.deref()?.status==='running')turn.expires=now+300000
      if(turn.expires<=now)this.launchTurns.delete(session)
    }
    for(const [id,f] of this.active)if(f.expires<=now)this.detach(id,f.token,'PANEL_OFFLINE')
    for(const [key,item] of this.queue)if(item.expires<=now)this.queue.delete(key)
    for(const [key,item] of this.turns)if(!this.launchTurns.has(item.sessionId))this.turns.delete(key)
  }
  private detach(id:string,token:string,reason:Reason='REF_REVOKED'){
    if(this.active.get(id)?.token!==token)return
    if(reason==='PANEL_OFFLINE')this.reconnecting.set(id,{token,until:Date.now()+120000})
    if(reason!=='PANEL_OFFLINE'){
      const owner=this.owner(id)
      if(owner)stamps.delete(owner)
      if(reason==='REF_REVOKED'){
        this.revoked.add(token)
        if(this.revoked.size>512)this.revoked.delete(this.revoked.values().next().value!)
      }
    }
    this.active.delete(id)
    const launch=this.launchTurns.get(id)
    if(launch)launch.waiting=undefined
    this.commands.revoke(id)
    this.answers.delete(id)
    this.retire(id,reason)
    for(const [key,item] of this.queue)if(item.sessionId===id)this.queue.delete(key)
  }
  allowsFeedback(session:string|undefined){
    if(!session)return false
    this.prune()
    const active=this.active.get(session)
    return !!active&&!active.suspended&&!!active.target.feedback
  }
  focus(input:{sessionId:string;token:string;target?:Selection;clear?:boolean;cursor?:number;resume?:boolean;suspend?:boolean}){
    this.prune()
    const {sessionId,token,target,clear,cursor}=input
    if(typeof sessionId!=='string'||!sessionId||sessionId.length>256||!/^[a-f0-9-]{36}$/.test(token))throw Error('无效的会话或关联')
    const active=this.active.get(sessionId)
    if(clear){
      if(this.reconnecting.get(sessionId)?.token===token)this.reconnecting.delete(sessionId)
      this.detach(sessionId,token)
      // A delayed explicit unlink can arrive after the sixty-second heartbeat lease.
      this.revoked.add(token)
      if(this.revoked.size>512)this.revoked.delete(this.revoked.values().next().value!)
      return {linked:false}
    }
    if(input.suspend){
      if(active?.token===token){
        active.expires=Date.now()+60000
        if(!active.suspended){active.suspended=true;this.commands.revoke(sessionId)}
      }
      return {linked:false}
    }
    if(target){
      if(this.revoked.has(token))return {linked:false,reason:'other'}
      if(input.resume && active && active.token!==token)return {linked:false,reason:'other'}
      const selection=validateTarget(target)
      if(active){
        const old=active.target
        if(active.token!==token||old.project!==selection.project){
          this.detach(sessionId,active.token,'REF_REVOKED')
          if(active.token===token)return {linked:false,reason:'other'}
        }
        else if(old.scope!==selection.scope||old.readOnly!==selection.readOnly||
          old.scope==='selected'&&scopeKey({...old,autoApply:selection.autoApply})!==scopeKey(selection)||
          old.scope==='page'&&old.revision!==selection.revision&&old.pageId!==selection.pageId)
          this.detach(sessionId,token,'SCOPE_CHANGED')
        else if(old.revision!==selection.revision){
          // A new snapshot keeps the task binding. Never deliver a stale command to it.
          this.commands.revoke(sessionId)
          this.answers.delete(sessionId)
        }
      }
      const consumed=active?.token===token?active.consumed:undefined
      if(consumed)selection.references=selection.references?.filter(ref=>!ref.key||!consumed.includes(ref.key))
      const same=active&&this.active.get(sessionId)===active&&scopeKey(active.target)===scopeKey(selection)
      this.reconnecting.delete(sessionId)
      this.active.set(sessionId,{sessionId,token,target:selection,consumed,expires:Date.now()+60000,grantId:same?active.grantId:randomUUID()})
    }else if(active?.token!==token||active.suspended)return {linked:false,reason:active&&!active.suspended?'other':'missing'}
    else active.expires=Date.now()+60000
    const answer=this.answers.get(sessionId)
    const connected={linked:true,instance:this.instance}
    if(answer?.cloud&&!this.active.get(sessionId)?.target.cloudEnabled){
      this.commands.revoke(sessionId)
      return connected
    }
    const request=this.commands.take(sessionId,token)
    if(request?.kind==='batch'&&answer?.batch||request?.kind==='cloud'&&answer?.cloud)return {...connected,answer:{...answer,receipt:request.id,traceId:request.traceId}}
    if(answer?.batch||answer?.cloud)return connected
    return {...connected,consumed:this.active.get(sessionId)?.consumed,answer:answer && answer.cursor>(cursor??0)?answer:undefined}
  }
  private resolve(session:string|undefined,ref:unknown){
    if(!session||typeof ref!=='string')return
    this.prune()
    const turn=this.turns.get(ref)
    if(turn?.sessionId===session && this.active.get(session)?.token===turn.token)return turn
  }
  private latest(session:string|undefined,agent?:Agent){
    if(!session||!agent||this.owner(session)!==agent)return
    return [...this.turns].find(([,t])=>t.sessionId===session&&t.token===this.active.get(session)?.token)?.[0]
  }
  readonly guard=(exec:Execution & {name:string;arguments?:{ref?:string;action?:string}})=>{
    if(exec.name!=='ppt_studio')return
    const session=sessionOf(exec.agent)
    this.prune()
    if(exec.arguments?.action==='help'||exec.arguments?.action==='capabilities')return
    if(session&&exec.arguments?.action==='status'&&!exec.arguments.ref)return
    if(session&&[...libraryActions,'templates','open','create','status'].includes(exec.arguments?.action??'')&&this.launchTurns.has(session))return
    if(!this.resolve(session,exec.arguments?.ref??this.latest(session,exec.agent))){
      const traceId=randomUUID()
      const report=this.invalid(session,exec.arguments?.ref).report(traceId)
      this.remember(session,traceId,report.code)
      this.log?.warn('studio','tool rejected',{traceId:report.traceId,code:report.code,session:sessionTag(session)})
      return JSON.stringify(report)
    }
  }
  readonly tool={
    name:'ppt_studio',
    description: promptText.studio.toolDescription,
    parameters:{type:'object',required:['action'],additionalProperties:false,properties:{
      ref:{type:'string'},action:{type:'string',enum:actions},payload:{type:'string'}
    }},
    output:{schema:{type:'string'},render:(_:unknown,text:string)=>{
      if(text.startsWith('{"previewAttachment":')){
        const {previewAttachment,...data}=JSON.parse(text)
        return [{type:'text',text:JSON.stringify(data)},{type:'image',attachment:previewAttachment}]
      }
      return [{type:'text',text}]
    }},
    execute:async(input:{ref?:string;action:string;payload?:string},exec:Execution)=>{
      const start=Date.now()
      const action=actions.includes(input?.action)?input.action:'unknown'
      const traceId=randomUUID(),session=sessionOf(exec.agent)
      const target=this.resolve(session,input.ref)?.target
      const timings:Record<string,number>={}
      const context={action,traceId,session:sessionTag(session),projectHash:sessionTag(target?.project),revisionHash:sessionTag(target?.revision)}
      this.log?.debug('studio','started',context)
      try{
        if(action==='cloud'&&Object.keys(input).some(k=>!['action','payload','ref'].includes(k)))throw new CoachError('INVALID_FIELDS','cloud 只接受 ref 和 payload')
        const result=await this.run(input,exec,traceId,timings)
        this.log?.info('studio','tool completed',{...context,...timings,durationMs:Date.now()-start,resultChars:result.length})
        return result
      }
      catch(error){
        if(exec.signal.aborted)throw error
        const issue=problem(error).report(traceId)
        this.remember(session,traceId,issue.code)
        this.log?.error('studio','tool failed',{
          ...context,...timings,code:issue.code,next:issue.next,page:issue.issues?.[0]?.page??issue.page,count:issue.count,durationMs:Date.now()-start,
          ref:typeof input?.ref==='string'?sessionTag(input.ref):undefined,
          errorType:error instanceof Error?error.name:'unknown',
        })
        throw Error(JSON.stringify(issue))
      }
    }
  }
  private async run({ref,action,payload=''}:{ref?:string;action:string;payload?:string},exec:Execution,traceId:string,timings:Record<string,number>){
      exec.signal.throwIfAborted()
      const session=sessionOf(exec.agent)
      this.prune()
      if(action==='capabilities')return JSON.stringify({actions,association:{resume:'status',continuousBatch:true,readOnly:true,taskUndo:true},environment:officeEnvironment(),readFields:readable,help:helpTopics,
        consistency:{categories,actions:['audit','preview','batch'],elementAlign:elementFields.align.values,elementFont:supports('text','font')},
        preview:{pages:['all','changed','number[]'],columns:[1,8],commit:true,review:true,help:'preview'},
        audit:{story:true,rehearsal:true,viewing:{inches:120,meters:8,width:1920},help:'quality'},
        charts:{types:Object.keys(chartTypes),intents:Object.keys(intents),highlights:Object.keys(highlights),build:'focus',help:'chart'},visualSystems:Object.keys(systems),
        batch:{restyle:true,restyleOperations:Object.keys(operationLabels),reference:['style','layout','both'],compare:[2,3],transform:true,sections:true,renumber:true},
        cloud:{scope:'all',payload:{action:['status','check','sync']},sync:'仅当前项目，需用户明确要求、直接保存授权和本轮读取'},
        elementStyles:{fields:elementFields,diagramFrames,unit:'px'},
        canvas:canvasCapabilities,maxPages:100,workspaceFiles:!!this.workspace,visionService:!!this.vision,exportFormats:['pptx','pdf','both'],exportScope:'all'})
      if(action==='help')return studioHelp(payload)
      if(action==='status'&&!ref){
        if(!session)throw Error('请在当前用户会话中查询')
        this.restore(session,exec.agent)
        const live=this.active.get(session),linked=!!live&&!live.suspended
        if(!live&&this.reconnecting.has(session))return JSON.stringify({linked:false,state:'reconnecting',next:'右栏心跳中断，正在等待自动重连。稍后再查 status，勿重复提交或要求重新授权。'})
        const current=[...this.turns.entries()].find(([,turn])=>turn.sessionId===session&&this.owner(session)===exec.agent&&turn.token===live?.token)
        if(current&&linked){
          const [ref,turn]=current
          const state=turn.result==='unknown'?(this.commands.hasPending(session)?'saving':'unknown'):
            turn.result==='saved'&&live.target.revision===turn.target.revision?'sync_pending':turn.result==='pending'?'pending':'ready'
          return JSON.stringify({linked,state,ref,readOnly:live.target.readOnly,lastResult:turn.result,next:'用当前 ref 读取最新内容，未知结果先核对，勿重放'})
        }
        const waiting=this.launchTurns.get(session)?.waiting??(live?.suspended&&current?.[1].submitted?current[1]:undefined)
        if(waiting&&live&&waiting.grantId===live.grantId&&this.owner(session)===exec.agent)
          return JSON.stringify({linked,state:waiting.result==='saved'?'sync_pending':'saving',lastResult:waiting.result,next:'等待右栏同步后再用 status 获取新引用，勿重放上一批'})
        return JSON.stringify({linked,state:live?.suspended?'suspended':undefined,next:live?.suspended?'面板暂时挂起，恢复后用 status 继续，无需重新关联':linked?'当前操作未绑定此项目，请在当前对话发起编辑':'请在右栏选择项目并关联对话'})
      }
      if(action==='projects'||action==='examples'||action==='openProject'||action==='duplicate'){
        const turn=session&&this.launchTurns.get(session)
        if(!session||!turn||turn.restored||turn.agent.deref()!==exec.agent)throw Error('请在当前用户会话中查询')
        if(typeof payload!=='string'||payload.length>120)throw Error('请传入 120 字以内的关键词或本轮编号')
        if(action==='projects'||action==='examples'){
          const reply=await this.commands.request(session,{kind:action,query:payload.trim()},exec.signal,traceId)
          if(this.launchTurns.get(session)!==turn)throw Error('目录查询已过期')
          const {entries,truncated,state}=JSON.parse(reply)
          if(state==='declined')return JSON.stringify({state,next:'stop'})
          const library=turn.library??=new Map()
          return JSON.stringify({truncated,entries:entries.map(({id,name}:{id:string;name:string})=>{
            const key=randomUUID()
            library.set(key,{source:action,item:id})
            return {key,name}
          })})
        }
        const entry=turn.library?.get(payload)
        if(!entry||action==='openProject'&&entry.source!=='projects')throw Error('请用本轮 projects 返回的 key 打开项目，案例仅可 duplicate')
        if(turn.created)throw Error('本轮已有新项目或已切换项目，请在下一轮继续')
        turn.created=true
        const result=await this.commands.request(session,{kind:action,...entry},exec.signal,traceId)
        this.retire(session,'REF_SUPERSEDED')
        return result
      }
      if(action==='templates'||action==='open'||action==='create'){
        const turn=session&&this.launchTurns.get(session)
        if(!session||!turn||turn.restored)throw Error('请在当前用户会话中发起 PPT 请求')
        if(action==='open'||action==='templates')return this.commands.request(session,{kind:action},exec.signal,traceId)
        if(turn.created)throw Error('本轮已有新项目，请勿重复创建')
        if(typeof payload!=='string'||payload.length>16*1024*1024)throw new CoachError('PAYLOAD_TOO_LARGE','新稿过大',{field:'payload',allowed:[0,16*1024*1024]})
        const input=parsePayload(payload)
        const localTemplate=typeof input?.template==='string'&&/^local-[a-f0-9-]{36}$/.test(input.template)?input.template:undefined
        if(localTemplate)delete input.template
        let creation:{deck:ReturnType<typeof createDeck>;media?:Record<string,string>}
        if(input?.directory!==undefined){
          if(!this.workspace||!exec.agent)throw Error('宿主未提供会话工作区文件服务，请直接提交 Markdown 或 pages')
          creation=await fromWorkspace(this.workspace,exec.agent,exec.signal,input)
        }else{
          const deck=createDeck(input?.brief!==undefined?briefCreation(input):prepareCreation(input,turn.explicitChart))
          if(input?.brief!==undefined){
            // Limit automatic repair to the new brief before the first save.
            // The repair pass re-renders candidates and rejects regressions.
            deck.pages=deck.pages.map((page,i)=>layout(deck,i).findings.some(f=>f.level!=='suggestion')
              ?designPass(deck,i,'repair'):page)
          }
          if(deck.pages.some(autoGraph))await arrangeGraphs(deck.pages)
          if([...imageLimits(deck).keys()].some(ref=>!deck.assets?.[ref]))throw Error('需要配图，请指定 directory 或提供内嵌 assets')
          checkDeck(deck)
          creation={deck}
        }
        if(this.launchTurns.get(session)!==turn||turn.created)throw Error('本轮创建授权已失效')
        turn.created=true
        try{
          const result=await this.commands.request(session,{kind:'create',...creation,...(localTemplate&&{localTemplate})},exec.signal,traceId)
          this.log?.info('studio','creation acknowledged',{traceId,session:sessionTag(session),pages:creation.deck.pages.length})
          return result
        }
        catch(error){
          if(error instanceof CoachError&&error.report().retryable)turn.created=false
          throw error
        }
      }
      ref??=this.latest(session,exec.agent)
      const t=this.resolve(session,ref)
      if(!t)throw this.invalid(session,ref)
      if(this.registry?.get&&this.registry.get(t.sessionId)!==exec.agent)throw this.invalid(session)
      const liveFocus=()=>this.active.get(t.sessionId)
      // A receipt can beat React's new snapshot. Never inspect or replay on the old one.
      if(liveFocus()?.suspended||t.result==='saved'){
        // Cover a lost suspend (1.5s), snapshot (5s) and first retry tick.
        const attempts=t.result==='saved'?160:40
        for(let i=0;i<attempts&&this.resolve(session,ref)===t&&(liveFocus()?.suspended||t.result==='saved'&&liveFocus()?.target.revision===t.target.revision);i++)
          await delay(50,undefined,{signal:exec.signal})
        if(this.resolve(session,ref)!==t)throw this.invalid(session,ref)
      }
      const live=liveFocus()!
      if(live.suspended&&t.result==='saved')throw new CoachError('SYNC_PENDING','上一批已保存，右栏暂时挂起。恢复后用 status 核对新版，勿重放上一批',{next:'check_status'})
      if(live.suspended)throw new CoachError('PANEL_OFFLINE',reasons.PANEL_OFFLINE,{next:'check_status'})
      const writing=['batch','edit','propose'].includes(action)
      if(writing&&(live.target.readOnly||t.target.readOnly))throw new CoachError('SCOPE_DENIED','当前仅查看，不能修改演示稿',{next:'stop'})
      const fresh=live.target.revision!==t.target.revision
      if(!fresh&&t.result==='saved')throw new CoachError('SYNC_PENDING','已保存，等待面板同步新版，请稍后读取',{next:'check_status'})
      if(fresh&&scopeKey(t.target)!==scopeKey(live.target))throw new CoachError('SCOPE_CHANGED',reasons.SCOPE_CHANGED,{next:'check_status'})
      if(fresh&&this.answers.has(t.sessionId))throw new CoachError('BUSY','正在等待操作回执',{next:'check_status'})
      if(fresh&&t.result!=='saved')changedPages.delete(t)
      if(fresh&&t.submitted&&t.result&&t.result!=='unknown'){
        t.submitted=false;t.result=undefined;t.read=false;t.failed=undefined;this.stamp(t,false)
      }
      const previous=fresh?t.target:undefined
      const target=fresh?live.target:t.target
      if(fresh&&!writing&&['read','context','outline','audit','elements','styles','preview','status'].includes(action)){
        t.target=target;t.read=false;t.failed=undefined
      }
      const role=target.course?.kind??target.page.layout
      if(action==='rules')return JSON.stringify({...visualRules(target.design,role),personalDesign:live.target.personalDesign,consistency:consistencySpec(target.design)})
      const autoApply=target.autoApply===this.active.get(t.sessionId)?.target.autoApply?target.autoApply:undefined
      const design=target.design&&{...target.design,designRules:undefined,visual:undefined}
      const snapshots=target.snapshots??[{number:target.index+1,section:target.section,sectionName:target.sectionName,...target.page,canvas:target.canvas,course:target.course,clip:target.clip,source:target.source,hasPicture:target.hasPicture}]
      const access:Access={scope:target.scope??'page',numbers:snapshots.map(row=>row.number)}
      if(action==='status'){
        t.read=true
        return JSON.stringify({name:target.name,revision:target.revision,number:target.index+1,total:target.total,design,theme:target.theme,footer:target.footer,
          scope:access.scope,numbers:access.scope==='selected'?access.numbers:undefined,readOnly:!!target.readOnly,autoApply:!!autoApply,submitted:t.submitted,lastResult:t.result})
      }
      if(action==='outline'){
        t.read=true
        return JSON.stringify({name:target.name,total:target.total,scope:access.scope,design,theme:target.theme,footer:target.footer,
          pages:snapshots.map(({number,section,sectionName,title,layout,seconds,hasPicture,course,canvas})=>({number,section,sectionName,title,layout,variant:course?.kind,canvas:canvas?.mode,seconds,hasPicture}))})
      }
      if(action==='read'){
        const query=parsePayload(payload)
        const numbers=Array.isArray(query)?query:query?.pages
        const fields=Array.isArray(query)?undefined:query?.fields
        if(fields!==undefined&&(!Array.isArray(fields)||!fields.length||fields.length>readable.length||fields.some(key=>!readable.includes(key))))throw new CoachError('INVALID_FIELDS','请选择可读字段',{field:'fields',allowed:readable})
        if(!Array.isArray(numbers)||!numbers.length||numbers.length>100||new Set(numbers).size!==numbers.length)throw new CoachError('INVALID_PAGES','请提供页码数组，页码不能重复',{field:'pages',allowed:[1,100]})
        const pages=numbers.map(number=>{
          allowed(number,access)
          const row=snapshots.find(item=>item.number===number)!
          if(fields)return Object.fromEntries(Object.entries(row).filter(([key])=>key==='number'||fields.includes(key)))
          const {pageId:_id,visualRevision:_revision,...content}=row as Snapshot
          return row.canvas?{...content,canvas:{mode:row.canvas.mode,count:row.canvas.items.length,detail:'read fields=["canvas"]'}}:content
        })
        t.read=true
        if(!Array.isArray(query)&&query?.compact===true&&!fields){
          return JSON.stringify(snapshots.filter(p=>numbers.includes(p.number)).map(({number,title,course,layout,body})=>
            ({number,title,variant:course?.kind??layout,images:course?.images.filter(i=>i.role==='figure').length,chars:body.length})))
        }
        return JSON.stringify(pages)
      }
      if(action==='context'){
        t.read=true
        const {index,section,name,total,page,source,hasPicture,remarks,candidate}=target
        this.log?.debug('studio','context read',{
          traceId,ref:sessionTag(ref),session:sessionTag(t.sessionId),page:index+1,autoApply:!!autoApply,
        })
        return JSON.stringify({references:target.references?.map(({shot:_,...ref})=>ref),canvas:[1280,720],design,theme:target.theme,palette:palettes[target.theme as keyof typeof palettes],number:index+1,section,sectionName:target.sectionName,name,total,page,course:target.course,clip:target.clip,source,hasPicture,remarks,candidate,access,
          canvasMode:target.canvas?.mode,recommendedHelp:target.canvas?['canvas','elements','quality.visual']:designTopics(role),autoApply:!!autoApply})
      }
      if(t.submitted&&writing)throw new CoachError('ALREADY_SUBMITTED','待确认或结果未知的操作只能提交一次，请先核对状态。',{next:'check_status'})
      const current=()=>this.resolve(session,ref)===t&&!liveFocus()?.suspended&&liveFocus()?.grantId===live.grantId&&liveFocus()?.target.revision===target.revision&&liveFocus()?.target.autoApply===live.target.autoApply
      if(action==='cloud'){
        if(access.scope!=='all'||live.target.scope!=='all')throw new CoachError('SCOPE_DENIED','坚果云需要当前项目整稿授权',{next:'new_turn'})
        if(!live.target.cloudEnabled)throw new CoachError('PANEL_OFFLINE','当前面板未提供坚果云操作，请刷新右栏',{next:'stop'})
        const query=typeof payload==='string'&&payload.length<=128&&parsePayload(payload)
        const cloud=query?.action
        if(!['status','check','sync'].includes(cloud)||Object.keys(query).length!==1)throw new CoachError('INVALID_FIELDS','仅传 action，值为 status、check 或 sync',{field:'payload'})
        if(this.answers.has(t.sessionId)||this.commands.hasPending(t.sessionId))throw new CoachError('BUSY','请等待上一项操作结束',{next:'check_status'})
        if(cloud==='sync'){
          if(!autoApply||target.readOnly||live.target.readOnly||t.grantId!==live.grantId)throw new CoachError('SCOPE_DENIED','同步需要整稿直接保存授权',{next:'stop'})
          if(!cloudGrants.has(t))throw new CoachError('SCOPE_DENIED','需要用户单独发送“同步当前项目到坚果云”，每次仅同步一次',{next:'new_turn'})
          if(!t.read||fresh)throw new CoachError('READ_REQUIRED','请先读取当前版本的大纲或页面',{next:'read'})
          if(t.submitted)throw new CoachError('ALREADY_SUBMITTED','先核对上次保存结果',{next:'check_status'})
          cloudGrants.delete(t)
        }
        const {project,revision,pageId,index}=target
        const answer:Suggestion={cloud,project,revision,pageId,index,access,cursor:++this.sequence,pages:[],reason:'坚果云',autoApply:cloud==='sync'?autoApply:undefined}
        this.answers.set(t.sessionId,answer)
        try{
          const reply=await this.commands.request(t.sessionId,{kind:'cloud',token:t.token},exec.signal,traceId,timings)
          if(!current())throw this.invalid(session,ref)
          return cloudReceipt(reply)
        }finally{if(this.answers.get(t.sessionId)===answer)this.answers.delete(t.sessionId)}
      }
      // Keep the synchronous path for already-bound assets. Both operations validate
      // scope before reading the workspace and recheck the grant after every await.
      const prepareCandidate=(batch:Batch)=>{
        const guard=()=>{
          exec.signal.throwIfAborted()
          if(!current()||t.submitted&&writing)throw this.invalid(session,ref)
          if(this.answers.has(t.sessionId))throw Error('请等待上一项操作结束')
        }
        const loadMedia=()=>{
          if(batch.directory===undefined)return
          if(!this.workspace||!exec.agent)throw Error('宿主未提供工作区文件服务')
          const refs=batchRefs(batch)
          for(const row of snapshots){
            if(row.clip)refs.delete(row.clip)
            for(const image of row.course?.images??[])refs.delete(image.ref)
            if(row.canvas)for(const asset of canvasRefs(row.canvas))refs.delete(asset)
          }
          for(const asset of [target.design?.brand?.logo,target.design?.brand?.background])if(asset)refs.delete(asset)
          return batchMedia(this.workspace,exec.agent,exec.signal,batch.directory,refs)
        }
        const rows=[...(batch.updates??[]),...(batch.insert??[])]
        const pending=rows.some(autoGraph)?arrangeGraphs(rows).then(()=>{guard();return loadMedia()}):loadMedia()
        return pending&&{pending,guard}
      }
      if(action==='preview'||action==='elements'||action==='styles'||action==='audit'){
        if(payload.length>8*1024*1024)throw new CoachError('PAYLOAD_TOO_LARGE','预览参数过大')
        const validationStart=Date.now()
        const params=payload?parsePayload(payload):undefined
        const elementOffset=action==='elements'?params?.offset??0:undefined
        if(elementOffset!==undefined&&(!Number.isSafeInteger(elementOffset)||elementOffset<0))throw Error('offset 须为非负整数')
        const auditFormat=action==='audit'?params?.format??'both':undefined
        if(auditFormat!==undefined&&!['both','pdf','pptx'].includes(auditFormat))throw Error('请选择 pptx、pdf 或 both')
        const inspecting=action==='styles'||action==='audit'
        const focused=params?.story!==undefined||params?.rehearsal!==undefined||params?.viewing!==undefined
        if(focused&&(action!=='audit'||Object.keys(params).some(k=>!['pages','story','rehearsal','viewing'].includes(k))||
          [params.story,params.rehearsal].some(v=>v!==undefined&&typeof v!=='boolean')||!(params.story||params.rehearsal||params.viewing)))
          throw new CoachError('INVALID_FIELDS','专项检查仅接受 audit 的 story、rehearsal、viewing 和可选 pages，至少开启一项',{help:'quality'})
        let viewing:Viewing|undefined
        if(params?.viewing!==undefined){
          const v=params.viewing
          if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['inches','meters','width'].includes(k)))throw Error('请提供幕布英寸、后排米数和投影宽度参数')
          viewing={...defaultViewing,...v,mode:'far'} as Viewing
          viewingScale(viewing)
        }
        if(inspecting&&payload&&(!params||typeof params!=='object'||Array.isArray(params)))throw Error('检查参数须为对象')
        const auditPages=inspecting&&params?.pages!==undefined?params.pages:inspecting?access.numbers:undefined
        if(inspecting){
          if(!Array.isArray(auditPages)||!auditPages.length||auditPages.length>access.numbers.length||
            new Set(auditPages).size!==auditPages.length)throw Error('请提供不重复的授权页码')
          for(const n of auditPages)allowed(n,access)
        }
        let grid:Suggestion['grid']
        if(action==='preview'&&(params?.pages!==undefined||params?.mode!==undefined||params?.columns!==undefined)){
          if(params.number!==undefined||!['grid','overview'].includes(params.mode??'grid'))throw Error('拼图请用 pages 和 grid 或 overview，不传 number')
          const list=params.pages??'all'
          const last=changedPages.get(t)
          if(params.since!==undefined&&(list!=='changed'||params.since!==last?.base))throw Error('since 需要最近一次保存前的版本')
          const numbers=list==='all'?access.numbers:list==='changed'?last?.numbers:list
          if(!Array.isArray(numbers)||!numbers.length||numbers.length>access.numbers.length||new Set(numbers).size!==numbers.length)throw Error('请提供不重复的授权页码，changed 需要本轮有已保存的修改')
          for(const n of numbers)allowed(n,access)
          const columns=params.columns??Math.min(8,Math.ceil(Math.sqrt(numbers.length)))
          if(!Number.isInteger(columns)||columns<1||columns>8)throw Error('columns 须为 1 到 8 的整数')
          grid={numbers,columns:Math.min(columns,numbers.length)}
        }
        if(params?.review!==undefined&&(action!=='preview'||typeof params.review!=='boolean'||(grid&&params.review)))
          throw new CoachError('INVALID_FIELDS','视觉评审仅支持单页 preview，请传 number 和布尔值 review',{field:'review',help:'preview'})
        const number=grid?.numbers[0]??auditPages?.[0]??(payload?params?.number:target.index+1)
        allowed(number,access)
        if(this.answers.has(t.sessionId))throw Error('请等待上一项操作结束')
        const {project,revision,pageId,index}=target
        // Candidate preview runs against the bound revision without reserving a submission.
        const {number:_page,compact:_compact,review:_review,mode:_mode,pages:_pages,columns:_columns,since:_since,...raw}=action==='preview'?params??{}:{}
        const candidate:Batch=expandBatch(raw,access,target.total)
        if(candidate.insert!==undefined||candidate.delete!==undefined||candidate.order!==undefined)throw Error('单页预览不支持增删或重排页面')
        if(!grid&&candidate.updates!==undefined){
          if(!Array.isArray(candidate.updates)||!candidate.updates.length||!candidate.updates.some(u=>u?.number===number))throw Error('预览 updates 须包含目标页')
        }
        if(Object.keys(candidate).length)validateBatch(candidate,access,target.total)
        if(candidate.restyle?.reference!==undefined){
          const targets=candidate.restyle.pages
          if(!Array.isArray(targets)||(grid?.numbers??[number]).some(n=>!targets.includes(n)))throw Error('套用样页时请预览目标页，样页本身保持不变')
        }
        if(candidate.standardize){
          const selected=grid?.numbers??[number]
          if(candidate.standardize.pages&&selected.some(n=>!candidate.standardize!.pages!.includes(n)))throw Error('standardize.pages 须包含预览目标页')
          candidate.standardize.pages=selected
        }
        timings.validateMs=Date.now()-validationStart
        const mediaStart=Date.now()
        const prep=prepareCandidate(candidate)
        const media=prep?await prep.pending:undefined
        timings.mediaMs=Date.now()-mediaStart
        prep?.guard()
        const answer:Suggestion={grid,auditFormat,elementOffset,project,revision,pageId,index,access,batch:candidate,media,compact:params?.compact===true,review:params?.review===true,...(auditPages?{auditPages}:{previewPage:number}),cursor:++this.sequence,pages:[],reason:'预览'}
        if(focused){answer.story=!!params.story;answer.rehearsal=!!params.rehearsal;answer.viewing=viewing}
        this.answers.set(t.sessionId,answer)
        try{
          const reply=await this.commands.request(t.sessionId,{kind:'batch',token:t.token},exec.signal,traceId,timings)
          if(!current())throw this.invalid(session,ref)
          if(focused){
            const result=JSON.parse(reply)
            if(answer.story&&!result?.story||answer.rehearsal&&!result?.rehearsal||answer.viewing&&!result?.viewing)throw Error('右栏尚未支持本次检查，请刷新后重试')
          }
          if(auditPages||action==='elements'){t.read=true;return reply}
          const {png,review,totalElements,totalFindings,boxes,manual,tables,figures,findings,errors,warnings,checked,overview,cacheHits}=JSON.parse(reply)
          let candidateId:string|undefined
          if(Object.keys(candidate).length&&!target.readOnly&&!errors?.length&&(!grid||overview)){
            candidateId=randomUUID()
            const keep=(previews.get(t)??[]).filter(p=>p.revision===revision&&p.expires>Date.now()&&(!p.media||!media)).slice(-3)
            previews.set(t,[...keep,{id:candidateId,revision,scope:scopeKey(target),grantId:live.grantId,expires:Date.now()+300000,batch:candidate,media,single:grid?undefined:number}])
          }
          const data={number,candidateId,baseRevision:revision,overview,cacheHits,totalElements,totalFindings,checked,canvas:[1280,720],boxes,manual,tables,figures,findings,errors,warnings,
            ...(answer.review&&{review:review??{unavailable:'当前右栏未返回评审证据，请重新加载插件后预览'}})}
          t.read=true
          try{
            const route=(exec.agent as Agent&{model?:{current:()=>{provider:string;model:string}|undefined}}).model?.current()
            if(this.vision&&route&&png&&(await this.vision.llm.resolveModelInfo(route.provider,route.model)).inputModalities?.includes('image')){
              const [previewAttachment]=await this.vision.attachments.saveImages([{data:Buffer.from(png,'base64'),mediaType:'image/png',name:'slide-'+number+'.png'}])
               if(previewAttachment&&current())return JSON.stringify({previewAttachment,...data})
            }
          }catch{this.log?.warn('studio','preview image unavailable',{number})}
          if(!current())throw this.invalid(session,ref)
          return JSON.stringify(data)
        }finally{if(this.answers.get(t.sessionId)===answer)this.answers.delete(t.sessionId)}
      }
      if(!t.read&&action!=='export')throw new CoachError('READ_REQUIRED','请先读取本页。',{next:'read'})
      if(previous&&writing&&action!=='batch')throw new CoachError('REVISION_CONFLICT',reasons.REVISION_CONFLICT,{next:'read'})
      if(action==='batch'||action==='export'){
        if(typeof payload!=='string'||payload.length>8*1024*1024)throw new CoachError('PAYLOAD_TOO_LARGE','批量内容过大',{field:'payload',allowed:[0,8*1024*1024]})
        const exporting=action==='export'
        if(exporting&&access.scope!=='all')throw new CoachError('SCOPE_DENIED','导出需要整份项目授权',{next:'new_turn'})
        if(exporting&&!['pptx','pdf','both'].includes(payload))throw new CoachError('INVALID_FORMAT','请选择 pptx、pdf 或 both',{help:'export'})
        const validationStart=Date.now()
        const raw=exporting?{}:parsePayload(payload)
        const resolvePreview=(id:string)=>{
          const saved=previews.get(t)?.find(p=>p.id===id)
          if(!saved||saved.expires<=Date.now()||saved.revision!==target.revision||saved.grantId!==live.grantId||saved.scope!==scopeKey(target)||previous)
            throw new CoachError('REVISION_CONFLICT','候选已过期或项目已变化，请重新预览',{next:'read'})
          return saved
        }
        let prepared:Prepared|undefined,choices:DesignChoice[]|undefined
        if(raw?.compare!==undefined){
          if(Object.keys(raw).length!==1||!Array.isArray(raw.compare)||![2,3].includes(raw.compare.length))throw Error('compare 请单独传入 2–3 个单页候选')
          const ids=new Set<string>(),labels=new Set<string>()
          let page:number|undefined
          choices=raw.compare.map((row:{candidateId:string;label:string})=>{
            if(!row||Object.keys(row).length!==2||typeof row.candidateId!=='string'||typeof row.label!=='string'||!row.label.trim()||row.label.length>40||/[\x00-\x1f]/.test(row.label))throw Error('每个方案需要 candidateId 和 1–40 字名称 label')
            const label=row.label.trim()
            if(ids.has(row.candidateId)||labels.has(label))throw Error('请使用不同的候选和名称')
            ids.add(row.candidateId);labels.add(label)
            const saved=resolvePreview(row.candidateId)
            page??=saved.single
            if(!page||saved.single!==page||saved.media||choicePage(saved.batch)!==page)throw Error('仅可比较同页的单页视觉调整，请使用项目内已有素材')
            validateBatch(saved.batch,access,target.total)
            return {label,batch:saved.batch}
          })
        }
        if(raw?.commit!==undefined){
          if(Object.keys(raw).some(k=>!['commit','patch'].includes(k))||typeof raw.commit!=='string')throw Error('commit 只接受候选标识和可选的 patch')
          prepared=resolvePreview(raw.commit)
        }
        const batch:Batch=choices?{}:prepared?structuredClone(prepared.batch):expandBatch(raw,access,target.total,previous?undefined:t.failed)
        if(prepared&&raw.patch!==undefined){
          if(batch.updates?.length!==1||!Array.isArray(raw.patch)||!raw.patch.length)throw Error('patch 需要单页更新候选和元素数组')
          const row=batch.updates[0]
          row.elements=[...(row.elements??[]),...raw.patch]
        }
        t.failed=undefined
        const rejectBatch=(error:unknown):never=>{
          const issue=problem(error)
          if(!exporting&&issue.code==='BATCH_VALIDATION_FAILED'&&issue.options.issues?.length&&issue.options.issues.length===issue.options.count&&batch.updates?.length&&JSON.stringify(batch).length<=128000&&
            !batch.insert?.length&&!batch.delete?.length&&!batch.order&&issue.options.issues?.every(item=>batch.updates!.some(row=>row.number===item.page))){
            t.failed=batch
            throw new CoachError(issue.code,issue.message+'。用 retry:true 和 updates 完整替换问题页更新，保留其余操作。',{...issue.options,next:'retry_batch'})
          }
          throw issue
        }
        if(!exporting&&!choices){try{validateBatch(batch,access,target.total)}catch(error){rejectBatch(error)}}
        if(!exporting&&previous){
          if(!canRebase(previous,target,batch))throw new CoachError('REVISION_CONFLICT',reasons.REVISION_CONFLICT,{next:'read'})
          t.target=target
        }
        if(this.answers.has(t.sessionId))throw Error('请等待上一项操作结束')
        timings.validateMs=Date.now()-validationStart
        const mediaStart=Date.now()
        const prep=prepared||choices?undefined:prepareCandidate(batch)
        const media=prep?await prep.pending:prepared?.media
        timings.mediaMs=Date.now()-mediaStart
        prep?.guard()
        const {project,revision,pageId,index}=target
        const answer:Suggestion={project,revision,pageId,index,autoApply:choices?undefined:autoApply,access,batch,media,choices,taskId:t.taskId,
          format:exporting?payload as Suggestion['format']:undefined,cursor:++this.sequence,pages:[],reason:'会话批量改稿'}
        this.answers.set(t.sessionId,answer)
        if(!exporting){t.submitted=true;t.result='unknown';this.stamp(t,true)}
        try{
          const result=await this.commands.request(t.sessionId,{kind:'batch',token:t.token,exporting},exec.signal,traceId,timings)
          if(!exporting){
            let state:unknown
            try{state=JSON.parse(result)?.state}catch{ /* Older clients may send plain text. */ }
            if(state==='saved'||state==='pending')t.result=state
            if(state==='saved'){
              const receipt=JSON.parse(result)
              const changed=receipt.changedPages??receipt.updated
              if(Array.isArray(changed))changedPages.set(t,{base:revision,numbers:changed.filter(Number.isSafeInteger)})
              else changedPages.delete(t)
              previews.delete(t);t.read=false;this.stamp(t,false)
            }
          }
          this.log?.info('studio',exporting?'export acknowledged':'batch acknowledged',{traceId,session:sessionTag(t.sessionId),scope:access.scope,
            updates:batch.updates?.length??0,inserted:batch.insert?.length??0,removed:batch.delete?.length??0})
          return result
        }catch(error){
          if(exec.signal.aborted||!problem(error).report().retryable)throw error
          if(!exporting){t.submitted=false;t.result=undefined;this.stamp(t,false)}
          return rejectBatch(error)
        }finally{
          if(this.answers.get(t.sessionId)===answer)this.answers.delete(t.sessionId)
        }
      }
      if(typeof payload!=='string'||!payload.trim()||payload.length>52000)throw Error('改稿内容为空或过长')
      let proposed:unknown
      if(action==='edit'){
        const base=target.candidate?.[0]??target.page
        const result=localEdit({...blank(),...base},payload)
        if(!result || result[0].source)throw Error('请使用 propose 提交结构化改稿。来源请用 batch 的 source 字段修改。')
        proposed=result.length===1 && target.candidate?.length===2?[result[0],target.candidate[1]]:result
      }else if(action==='propose')proposed=parsePayload(payload)
      else throw Error('未知操作')
      if(!Array.isArray(proposed)||proposed.length<1||proposed.length>2||target.total+proposed.length-1>100)
        throw Error('仅可修改本页或拆成两页，整份项目不超过 100 页。')
      const pages=proposed.map(editable)
      const course=target.page.layout==='course'
      if(course ? pages.length!==1||pages[0].layout!=='course' : pages.some(page=>page.layout==='course'))
        throw Error('课程改稿请保留原版式和页面结构')
      const warnings:string[]=[]
      for(const [i,p] of pages.entries()){
        if((!p.title.trim()&&target.course?.kind!=='figure-only'&&!(p.layout==='figure'&&target.hasPicture&&!p.body.trim())) || (p.layout==='figure' && (i!==0||!target.hasPicture)))throw Error('标题为空或没有配图')
        if(p.layout==='course')continue
        if(p.layout==='compare' && p.body.split('\n').filter(s=>s.trim()).length!==2)throw Error('对照页需要两行正文')
        const audit=layout({name:target.name,theme:'jade',pages:[{...blank(),...p,section:target.section,source:target.source}]},0)
        const errors=audit.errors.filter(x=>x!=='请添加配图')
        if(errors.length)throw Error(errors.join('、'))
        warnings.push(...audit.warnings)
      }
      const {project,revision,pageId,index}=target
      if(this.answers.has(t.sessionId))throw Error('请等待上一项操作结束')
      this.answers.set(t.sessionId,{project,revision,pageId,index,cursor:++this.sequence,pages,traceId,taskId:t.taskId,
        autoApply,
        reason:'会话改稿 · 第 '+(index+1)+' 页 · '+target.section})
      this.commands.notify(t.sessionId,t.token)
      t.submitted=true;t.result='submitted';this.stamp(t,true)
      this.log?.info('studio','candidate submitted',{
        traceId,ref:sessionTag(ref),session:sessionTag(t.sessionId),page:index+1,action,pages:pages.length,autoApply:!!autoApply,
      })
      return JSON.stringify({state:'submitted',name:target.name,number:index+1,autoApply:!!autoApply,warnings,
        message:autoApply?'已提交改稿，等待右栏核对版本并保存。':'已提交候选，请讲者在右栏对比并确认。'})
    }
  install(ctx:ConversationHost){
    this.registry=ctx.agents
    ctx.tools.register(this.tool)
    ctx.tools.guard(this.guard)
    ctx.on('agent/status',({agent,status})=>{
      const id=sessionOf(agent)
      if(!id||status!=='idle'||this.owner(id)&&this.owner(id)!==agent)return
      stamps.delete(agent)
      this.launchTurns.delete(id)
      this.commands.revoke(id)
      for(const [ref,turn] of this.turns)if(turn.sessionId===id)this.turns.delete(ref)
    })
    ctx.on('agent/inbox/inserted',({agent,message})=>{
      if(message.source.kind!=='user'||message.source.principal)return
      this.prune()
      const id=sessionOf(agent)
      if(!id)return
      for(const turn of this.turns.values())if(turn.sessionId===id)cloudGrants.delete(turn)
      if(this.answers.get(id)?.cloud==='sync')this.commands.revoke(id)
      const f=this.active.get(id)
      if(!f)return
      const saving=this.saving(id,agent,f)
      if(f.suspended&&!saving)return
      this.queue.set(JSON.stringify([id,message.id]),{...f,saving,sender:new WeakRef(agent),expires:Date.now()+300000})
      if(f.target.references?.length){
        const keys=f.target.references.flatMap(ref=>ref.key?[ref.key]:[])
        f.consumed=[...f.consumed??[],...keys].slice(-32)
        f.target={...f.target,references:[]}
      }
    })
    ctx.on('agent/inbox/discarded',({agent,message})=>{
      const id=sessionOf(agent)
      if(id)this.queue.delete(JSON.stringify([id,message.id]))
    })
    ctx.on('agent/pre-step',async({agent,messages},next)=>{
      const id=sessionOf(agent)
      if(!id)return next()
      const user=messages.filter(m=>m.source.kind==='user'&&!m.source.principal)
      const key=(m:Message)=>JSON.stringify([id,m.id])
      let item=user.length?this.queue.get(key(user[user.length-1])):undefined
      for(const m of user)this.queue.delete(key(m))
      const decision=await next()
      if(!user.length || decision.kind!=='enter')return decision
      const saving=item?.saving??(item&&this.saving(id,agent,item))
      this.commands.revoke(id)
      this.answers.delete(id)
      const last=user.at(-1)!
      const direct=Array.isArray(last.content)?last.content.map(part=>{
        const value=part as {type?:string;text?:unknown}
        return value?.type==='text'&&typeof value.text==='string'?value.text:''
      }).join(' '):''
      const explicitChart=/折线图?|柱状图?|条形图?|line chart|column chart|bar chart/i.test(direct)
      this.launchTurns.set(id,{expires:Date.now()+300000,created:false,agent:new WeakRef(agent),explicitChart})
      stamps.delete(agent)
      this.retire(id,'REF_SUPERSEDED')
      const live=this.active.get(id)
      // Supply just the data-brief contract on a new, unlinked creation request.
      // Never use material from a file, a tool, or a prior project to infer the task.
      if(!item&&!saving&&!live&&!explicitChart&&/ppt|幻灯片|演示文稿/i.test(direct)&&/新建|生成|制作|做一|做个|create|make/i.test(direct)
        &&/数据|图表|简报|研究汇报|chart|data brief/i.test(direct)){
        return {...decision,messages:[...decision.messages,{role:'user',id:randomUUID(),source:{kind:'ppt-studio'},
          content:[{type:'text',text:promptText.studio.help!.brief}]}]}
      }
      if(item&&saving&&item.sender?.deref()===agent&&item.expires>Date.now()&&live&&live.expires>Date.now()&&
        live.grantId===item.grantId&&live.grantId===saving.grantId&&(!ctx.agents?.get||ctx.agents.get(id)===agent)){
        if(live.suspended||saving.result!=='saved'||live.target.revision===saving.target.revision){
          this.launchTurns.get(id)!.waiting=saving
          return {...decision,messages:[...decision.messages,{role:'user',id:randomUUID(),source:{kind:'ppt-studio'},
            content:[{type:'text',text:'PPT 正在同步上一批修改。请先用 ppt_studio 的 status 获取本轮引用，重读最新版，勿重放上一批。'}]}]}
        }
        item={...live,target:{...live.target,references:undefined}}
      }else if(saving||item?.suspended)return decision
      if(!item||!live||live.suspended||live.token!==item.token||item.expires<=Date.now()||live.expires<=Date.now()||
        !sameGrant(live.target,item.target)){
        this.log?.debug('studio','pre-step skipped',{
          session:sessionTag(id),
          reason:!item?'no queued message':!live?'no live focus':'stale focus',
        })
        return decision
      }
      const ref=randomUUID(),taskId=randomUUID()
      const turn={...item,saving:undefined,sender:undefined,taskId,read:false,submitted:false,expires:Date.now()+300000}
      if(item.sender?.deref()===agent&&item.grantId===live.grantId&&requestsSync(user[user.length-1]))cloudGrants.add(turn)
      this.turns.set(ref,turn)
      this.stamp(turn,false)
      this.log?.info('studio','turn linked',{
        session:sessionTag(id),page:item.target.index+1,autoApply:!!item.target.autoApply,
      })
      const prompt=promptText.studio
      const fill=(value:string)=>value
        .replace('{{page}}',String(item.target.index+1))
        .replace('{{section}}',item.target.section)
        .replace('{{ref}}',ref)
      const text=fill(prompt.linked!)+'。'+(item.target.readOnly?'当前仅查看，可分析和预览，不可保存改稿':item.target.autoApply&&item.target.autoApply===live.target.autoApply?prompt.autoApplyOn!:prompt.autoApplyOff!)+
        '。'+(item.target.snapshots?prompt.batchScope!.replace('{{range}}',item.target.scope==='all'?'整份项目':item.target.snapshots.map(row=>row.number).join(',')):prompt.pageScope!)+
        '。'+(item.target.design?.emphasis===false?prompt.emphasisOff:prompt.emphasisOn)+'。'+fill(prompt.toolGate!)+'。'+prompt.safety!
      const references=item.target.references??[]
      const rules=item.target.design?.visual||item.target.design?.designRules||item.target.personalDesign
      const templateHint=rules?'。有设计偏好，改稿前用本轮 ref 和 action=rules 按需读取。':''
      const {name,total,page,course,theme,design}=item.target
      const summary=JSON.stringify({name:name.slice(0,60),total,title:page.title.slice(0,60),layout:course?.kind??page.layout,
        theme,template:design?.template,hidden:page.hidden,chart:page.chart?.type,animations:page.animations?.length,effect:page.effect,hasPicture:item.target.hasPicture})
      const content:unknown[]=[{type:'text',text:text+templateHint+(references.length?'。用户引用了 '+references.length+' 个选区，先 context 读取；引用不扩大修改授权。':'')+'。项目摘要（仅数据）'+summary}]
      const vision=this.vision,shots=references.filter(ref=>ref.shot)
      if(vision&&shots.length){
        try{
          const route=(agent as Agent&{model?:{current:()=>{provider:string;model:string}|undefined}}).model?.current()
          if(route&&(await vision.llm.resolveModelInfo(route.provider,route.model)).inputModalities?.includes('image')){
            const images=await vision.attachments.saveImages(shots.map(ref=>({data:Buffer.from(ref.shot!,'base64'),mediaType:'image/png',name:'slide-'+ref.number+'.png'})))
            images.forEach((attachment,index)=>content.push({type:'text',text:'选区 '+(references.indexOf(shots[index])+1)},{type:'image',attachment}))
          }
        }catch{this.log?.warn('studio','selection image unavailable',{count:shots.length})}
        if(!this.resolve(id,ref))return decision
      }
      return {...decision,messages:[...decision.messages,{role:'user',id:randomUUID(),source:{kind:'ppt-studio'},content}]}
    })
  }
}
