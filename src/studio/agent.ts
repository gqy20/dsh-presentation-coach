import { createHash, randomUUID } from 'node:crypto'
import { styleKeys,checkedPage, blank, heading, localEdit, sectionPattern, type Page } from './model'
import {checkBox,type Reference} from './elements'
import {palettes} from './geometry'
import { layout } from './layout'
import { Commands } from './commands'
import { batchMedia,fromWorkspace, type WorkspaceFiles } from './workspace-files'
import {courseMetadata,type Course} from './course'
import { imageLimits } from './media'
import { batchRefs,allowed, checkDeck, createDeck, validateBatch, type Access, type Snapshot } from './batch'

export type Editable=Pick<Page,typeof styleKeys[number]|'paragraphGap'|'layout'|'title'|'body'|'notes'|'seconds'>
export type Selection={
  references?:Reference[]
  project:string; revision:string; pageId:string; index:number; total:number; section:string
  name:string; page:Editable; hasPicture:boolean; source:string
  remarks?:string; candidate?:Editable[]; autoApply?:string; feedback?:boolean
  clip?:string; course?:Course; scope?:Access['scope']; snapshots?:Snapshot[]; theme?:string; footer?:string
}
export type Suggestion=Pick<Selection,'project'|'revision'|'pageId'|'index'> & {
  cursor:number; media?:Record<string,string>; pages:Editable[]; reason:string; autoApply?:string
  format?:'pptx'|'pdf'|'both'; batch?:import('./batch').Batch; receipt?:string; access?:Access
}
type Focus={consumed?:string[];sessionId:string;token:string;target:Selection;expires:number}
type Turn=Focus & {read:boolean; submitted:boolean}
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
  on(event:'agent/inbox/inserted'|'agent/inbox/discarded',fn:(ev:Event)=>void):unknown
  on(event:'agent/pre-step',fn:(ev:{agent:Agent;messages:Message[]},next:()=>Promise<Decision>)=>Promise<Decision>):unknown
  tools:{register(tool:SlideBridge['tool']):unknown;guard(fn:SlideBridge['guard']):unknown}
}
const expired='没有本轮有效的 PPT 引用，请在右栏重新关联页面后发送要求。'
function editable(data:unknown):Editable {
  const {layout,title,notes,body,font,textSize,textColor,effect,link,paragraphGap}=checkedPage(data,blank())
  const seconds=(data as Page).seconds
  if(!Number.isInteger(seconds)||seconds<1||seconds>3600)throw Error('预计秒数无效')
  return {layout,title:heading(title).title,body,notes,seconds,
    ...(font&&{font}),...(textSize&&{textSize}),...(textColor&&{textColor}),...(link&&{link}),
    ...(effect&&{effect}),...(paragraphGap!==undefined&&{paragraphGap})}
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
      return {...editable(row),clip:row.clip,...(row.course&&{course:courseMetadata(row.course)}),number:row.number,section:row.section,source:row.source,hasPicture:!!row.hasPicture}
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
  return {references:t.references,project:t.project,revision:t.revision,pageId:t.pageId,index:t.index,total:t.total,scope,snapshots,theme:t.theme,footer:t.footer,
    clip:t.clip,name:t.name.slice(0,120),section:t.section,page:editable(t.page),...(t.course&&{course:courseMetadata(t.course)}),source:t.source.slice(0,500),
    hasPicture:!!t.hasPicture,remarks:typeof t.remarks==='string'?t.remarks.slice(0,5000):undefined,
    candidate:t.candidate?.slice(0,2).map(editable),
    autoApply:typeof t.autoApply==='string'&&/^[a-f0-9-]{36}$/.test(t.autoApply)?t.autoApply:undefined,
    feedback:!!t.feedback}
}

export class SlideBridge {
  vision?:{llm:{resolveModelInfo:(provider:string,model:string)=>Promise<{inputModalities?:string[]}>};attachments:{saveImages:(images:{data:Uint8Array;mediaType:string;name:string}[])=>Promise<unknown[]>}}
  workspace?:WorkspaceFiles
  readonly commands=new Commands()
  private launchTurns=new Map<string,{expires:number;created:boolean}>()
  private active=new Map<string,Focus>()
  private queue=new Map<string,Focus>()
  private turns=new Map<string,Turn>()
  private answers=new Map<string,Suggestion>()
  private sequence=0
  constructor(private readonly log?:Logger){}
  private prune(){
    const now=Date.now()
    for(const [session,turn] of this.launchTurns)if(turn.expires<=now)this.launchTurns.delete(session)
    for(const [id,f] of this.active)if(f.expires<=now)this.detach(id,f.token)
    for(const store of [this.queue,this.turns])
      for(const [key,f] of store)if(f.expires<=now)store.delete(key)
  }
  private detach(id:string,token:string){
    if(this.active.get(id)?.token!==token)return
    this.active.delete(id)
    this.commands.revoke(id)
    this.answers.delete(id)
    for(const store of [this.queue,this.turns])
      for(const [key,item] of store)if(item.sessionId===id)store.delete(key)
  }
  allowsFeedback(session:string|undefined){
    if(!session)return false
    this.prune()
    return !!this.active.get(session)?.target.feedback
  }
  focus(input:{sessionId:string;token:string;target?:Selection;clear?:boolean;cursor?:number;resume?:boolean}){
    this.prune()
    const {sessionId,token,target,clear,cursor}=input
    if(typeof sessionId!=='string'||!sessionId||sessionId.length>256||!/^[a-f0-9-]{36}$/.test(token))throw Error('无效的会话或关联')
    const active=this.active.get(sessionId)
    if(clear){this.detach(sessionId,token);return {linked:false}}
    if(target){
      if(input.resume && active && active.token!==token)return {linked:false,reason:'other'}
      const selection=validateTarget(target)
      if(active && (active.token!==token||active.target.project!==selection.project||active.target.revision!==selection.revision||
        active.target.scope!==selection.scope||active.target.snapshots?.map(row=>row.number).join()!==selection.snapshots?.map(row=>row.number).join()))
        this.detach(sessionId,active.token)
      const consumed=active?.token===token?active.consumed:undefined
      if(consumed)selection.references=selection.references?.filter(ref=>!ref.key||!consumed.includes(ref.key))
      this.active.set(sessionId,{sessionId,token,target:selection,consumed,expires:Date.now()+60000})
    }else if(active?.token!==token)return {linked:false,reason:active?'other':'missing'}
    else active.expires=Date.now()+60000
    const answer=this.answers.get(sessionId)
    const request=this.commands.take(sessionId,token)
    if(request?.kind==='batch'&&answer?.batch)return {linked:true,answer:{...answer,receipt:request.id}}
    if(answer?.batch)return {linked:true}
    return {linked:true,consumed:this.active.get(sessionId)?.consumed,answer:answer && answer.cursor>(cursor??0)?answer:undefined}
  }
  private resolve(session:string|undefined,ref:unknown){
    if(!session||typeof ref!=='string')return
    this.prune()
    const turn=this.turns.get(ref)
    if(turn?.sessionId===session && this.active.get(session)?.token===turn.token)return turn
  }
  readonly guard=(exec:Execution & {name:string;arguments?:{ref?:string;action?:string}})=>{
    if(exec.name!=='ppt_studio')return
    const session=sessionOf(exec.agent)
    this.prune()
    if(session&&['open','create'].includes(exec.arguments?.action??'')&&this.launchTurns.has(session))return
    if(!this.resolve(session,exec.arguments?.ref))return expired
  }
  readonly tool={
    name:'ppt_studio',
    description: promptText.studio.toolDescription,
    parameters:{type:'object',required:['action'],additionalProperties:false,properties:{
      ref:{type:'string'},action:{type:'string',enum:['open','create','context','outline','read','batch','export','edit','propose']},payload:{type:'string'}
    }},
    output:{schema:{type:'string'},render:(_:unknown,text:string)=>[{type:'text',text}]},
    execute:async(input:{ref?:string;action:string;payload?:string},exec:Execution)=>{
      try{return await this.run(input,exec)}
      catch(error){
        this.log?.error('studio','tool failed',{
          action:input?.action,
          ref:typeof input?.ref==='string'?sessionTag(input.ref):undefined,
          session:sessionTag(sessionOf(exec.agent)),
          errorType:error instanceof Error?error.name:'unknown',
        })
        throw error
      }
    }
  }
  private async run({ref,action,payload=''}:{ref?:string;action:string;payload?:string},exec:Execution){
      exec.signal.throwIfAborted()
      const session=sessionOf(exec.agent)
      this.prune()
      if(action==='open'||action==='create'){
        const turn=session&&this.launchTurns.get(session)
        if(!session||!turn)throw Error('请在当前用户会话中发起 PPT 请求')
        if(action==='open')return this.commands.request(session,{kind:'open'},exec.signal)
        if(turn.created)throw Error('本轮已有新项目，请勿重复创建')
        if(typeof payload!=='string'||payload.length>16*1024*1024)throw Error('新稿过大')
        const input=JSON.parse(payload)
        let creation:{deck:ReturnType<typeof createDeck>;media?:Record<string,string>}
        if(input?.directory!==undefined){
          if(!this.workspace||!exec.agent)throw Error('宿主未提供会话工作区文件服务，请直接提交 Markdown 或 pages')
          creation=await fromWorkspace(this.workspace,exec.agent,exec.signal,input)
        }else{
          const deck=createDeck(input)
          if([...imageLimits(deck).keys()].some(ref=>!deck.assets?.[ref]))throw Error('需要配图，请指定 directory 或提供内嵌 assets')
          checkDeck(deck)
          creation={deck}
        }
        if(this.launchTurns.get(session)!==turn||turn.created)throw Error('本轮创建授权已失效')
        turn.created=true
        try{
          const result=await this.commands.request(session,{kind:'create',...creation},exec.signal)
          this.log?.info('studio','creation acknowledged',{session:sessionTag(session),pages:creation.deck.pages.length})
          return result
        }
        catch(error){
          if(error instanceof Error&&error.message.includes('修正后重新提交'))turn.created=false
          throw error
        }
      }
      const t=this.resolve(session,ref)
      if(!t){
        this.log?.warn('studio','tool rejected',{reason:'expired',ref:sessionTag(ref),session:sessionTag(sessionOf(exec.agent))})
        throw Error(expired)
      }
      const target=t.target
      const snapshots=target.snapshots??[{number:target.index+1,section:target.section,...target.page,course:target.course,clip:target.clip,source:target.source,hasPicture:target.hasPicture}]
      const access:Access={scope:target.scope??'page',numbers:snapshots.map(row=>row.number)}
      if(action==='outline'){
        t.read=true
        return JSON.stringify({name:target.name,total:target.total,scope:access.scope,theme:target.theme,footer:target.footer,
          pages:snapshots.map(({number,section,title,layout,seconds,hasPicture})=>({number,section,title,layout,seconds,hasPicture}))})
      }
      if(action==='read'){
        const numbers=JSON.parse(payload)
        if(!Array.isArray(numbers)||!numbers.length||numbers.length>100)throw Error('请提供页码数组')
        const pages=numbers.map(number=>{allowed(number,access);return snapshots.find(row=>row.number===number)})
        t.read=true
        return JSON.stringify(pages)
      }
      if(action==='context'){
        t.read=true
        const {index,section,name,total,page,source,hasPicture,remarks,candidate}=target
        this.log?.debug('studio','context read',{
          ref:sessionTag(ref),session:sessionTag(t.sessionId),page:index+1,autoApply:!!target.autoApply,
        })
        return JSON.stringify({references:target.references?.map(({shot:_,...ref})=>ref),canvas:[1280,720],theme:target.theme,palette:palettes[target.theme as keyof typeof palettes],number:index+1,section,name,total,page,course:target.course,clip:target.clip,source,hasPicture,remarks,candidate,access,
          autoApply:!!target.autoApply})
      }
      if(!t.read || t.submitted)throw Error('请先读取本页，每轮只能提交一次候选。')
      if(action==='batch'||action==='export'){
        if(typeof payload!=='string'||payload.length>8*1024*1024)throw Error('批量内容过大')
        const exporting=action==='export'
        if(exporting&&(access.scope!=='all'||!['pptx','pdf','both'].includes(payload)))throw Error('导出需要整份项目授权和 pptx、pdf 或 both 格式')
        const batch=exporting?{}:JSON.parse(payload)
        if(!exporting)validateBatch(batch,access,target.total)
        let media:Record<string,string>|undefined
        if(batch.directory!==undefined){
          if(!this.workspace||!exec.agent)throw Error('宿主未提供工作区文件服务')
          const refs=batchRefs(batch)
          for(const row of snapshots){
            if(row.clip)refs.delete(row.clip)
            for(const image of row.course?.images??[])refs.delete(image.ref)
          }
          media=await batchMedia(this.workspace,exec.agent,exec.signal,batch.directory,refs)
          if(this.resolve(session,ref)!==t||t.submitted)throw Error(expired)
        }
        const {project,revision,pageId,index,autoApply}=target
        const answer:Suggestion={project,revision,pageId,index,autoApply,access,batch,media,
          format:exporting?payload as Suggestion['format']:undefined,cursor:++this.sequence,pages:[],reason:'会话批量改稿'}
        this.answers.set(t.sessionId,answer)
        t.submitted=true
        try{
          const result=await this.commands.request(t.sessionId,{kind:'batch',token:t.token,exporting},exec.signal)
          this.log?.info('studio',exporting?'export acknowledged':'batch acknowledged',{session:sessionTag(t.sessionId),scope:access.scope,
            updates:batch.updates?.length??0,inserted:batch.insert?.length??0,removed:batch.delete?.length??0})
          return result
        }catch(error){
          t.submitted=false
          throw error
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
      }else if(action==='propose')proposed=JSON.parse(payload)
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
      const autoApply=target.autoApply===this.active.get(t.sessionId)?.target.autoApply
        ?target.autoApply:undefined
      this.answers.set(t.sessionId,{project,revision,pageId,index,cursor:++this.sequence,pages,
        autoApply,
        reason:'会话改稿 · 第 '+(index+1)+' 页 · '+target.section})
      t.submitted=true
      this.log?.info('studio','candidate submitted',{
        ref:sessionTag(ref),session:sessionTag(t.sessionId),page:index+1,action,pages:pages.length,autoApply:!!autoApply,
      })
      return (autoApply?'已提交改稿，讲者已开启自动应用，右栏核对版本后保存，改前版本保留。':
        '已在 PPT 右栏生成候选，请讲者对比并确认。')+warnings.join('、')
    }
  install(ctx:ConversationHost){
    ctx.tools.register(this.tool)
    ctx.tools.guard(this.guard)
    ctx.on('agent/inbox/inserted',({agent,message})=>{
      if(message.source.kind!=='user'||message.source.principal)return
      this.prune()
      const id=sessionOf(agent)
      if(!id)return
      const f=this.active.get(id)
      if(!f)return
      this.queue.set(JSON.stringify([id,message.id]),{...f,expires:Date.now()+300000})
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
      const item=user.length?this.queue.get(key(user[user.length-1])):undefined
      for(const m of user)this.queue.delete(key(m))
      const decision=await next()
      if(!user.length || decision.kind!=='enter')return decision
      this.commands.revoke(id)
      this.launchTurns.set(id,{expires:Date.now()+300000,created:false})
      for(const [ref,t] of this.turns)if(t.sessionId===id)this.turns.delete(ref)
      const live=this.active.get(id)
      if(!item||!live||live.token!==item.token||item.expires<=Date.now()||live.expires<=Date.now()||
        live.target.revision!==item.target.revision || live.target.project!==item.target.project){
        this.log?.debug('studio','pre-step skipped',{
          session:sessionTag(id),
          reason:!item?'no queued message':!live?'no live focus':'stale focus',
        })
        return decision
      }
      const ref=randomUUID()
      this.turns.set(ref,{...item,read:false,submitted:false,expires:Date.now()+300000})
      this.log?.info('studio','turn linked',{
        session:sessionTag(id),page:item.target.index+1,autoApply:!!item.target.autoApply,
      })
      const prompt=promptText.studio
      const fill=(value:string)=>value
        .replace('{{page}}',String(item.target.index+1))
        .replace('{{section}}',item.target.section)
        .replace('{{ref}}',ref)
      const text=fill(prompt.linked!)+'。'+(item.target.autoApply?prompt.autoApplyOn!:prompt.autoApplyOff!)+
        '。'+(item.target.snapshots?prompt.batchScope!.replace('{{range}}',item.target.scope==='all'?'整份项目':item.target.snapshots.map(row=>row.number).join(',')):prompt.pageScope!)+
        '。'+fill(prompt.toolGate!)+'。'+prompt.safety!
      const references=item.target.references??[]
      const content:unknown[]=[{type:'text',text:text+(references.length?'。用户引用了 '+references.length+' 个选区，先 context 读取；引用不扩大修改授权。':'')}]
      const vision=this.vision,shots=references.filter(ref=>ref.shot)
      if(vision&&shots.length){
        try{
          const route=(agent as Agent&{model?:{current:()=>{provider:string;model:string}|undefined}}).model?.current()
          if(route&&(await vision.llm.resolveModelInfo(route.provider,route.model)).inputModalities?.includes('image')){
            const images=await vision.attachments.saveImages(shots.map(ref=>({data:Buffer.from(ref.shot!,'base64'),mediaType:'image/png',name:'slide-'+ref.number+'.png'})))
            images.forEach((attachment,index)=>content.push({type:'text',text:'选区 '+(references.indexOf(shots[index])+1)},{type:'image',attachment}))
          }
        }catch{this.log?.warn('studio','selection image unavailable',{count:shots.length})}
        if(this.active.get(id)?.token!==item.token)return decision
      }
      return {...decision,messages:[...decision.messages,{role:'user',id:randomUUID(),source:{kind:'ppt-studio'},content}]}
    })
  }
}
