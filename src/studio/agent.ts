import { createHash, randomUUID } from 'node:crypto'
import { checkedPage, blank, heading, localEdit, sectionPattern, type Page } from './model'
import { layout } from './layout'

export type Editable=Pick<Page,'layout'|'title'|'body'|'notes'|'seconds'>
export type Selection={
  project:string; revision:string; pageId:string; index:number; total:number; section:string
  name:string; page:Editable; hasPicture:boolean; source:string
  remarks?:string; candidate?:Editable[]; autoApply?:string; feedback?:boolean
}
export type Suggestion=Pick<Selection,'project'|'revision'|'pageId'|'index'> & {
  cursor:number; pages:Editable[]; reason:string; autoApply?:string
}
type Focus={sessionId:string;token:string;target:Selection;expires:number}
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
  const {layout,title,notes,body}=checkedPage(data,blank())
  const seconds=(data as Page).seconds
  if(!Number.isInteger(seconds)||seconds<1||seconds>3600)throw Error('预计秒数无效')
  return {layout,title:heading(title).title,body,notes,seconds}
}
function validateTarget(t:Selection):Selection {
  if(!t || ![t.project,t.pageId,t.revision].every(v=>typeof v==='string' && /^[\w-]{1,80}$/.test(v))
    || !Number.isInteger(t.index)||!Number.isInteger(t.total)||t.index<0||t.index>=t.total||t.total>100
    || !sectionPattern.test(t.section)||typeof t.name!=='string'||typeof t.source!=='string')throw Error('页面引用无效')
  return {project:t.project,revision:t.revision,pageId:t.pageId,index:t.index,total:t.total,
    name:t.name.slice(0,120),section:t.section,page:editable(t.page),source:t.source.slice(0,500),
    hasPicture:!!t.hasPicture,remarks:typeof t.remarks==='string'?t.remarks.slice(0,5000):undefined,
    candidate:t.candidate?.slice(0,2).map(editable),
    autoApply:typeof t.autoApply==='string'&&/^[a-f0-9-]{36}$/.test(t.autoApply)?t.autoApply:undefined,
    feedback:!!t.feedback}
}

// A message owns a frozen page. The right pane may turn to another page while it runs.
export class SlideBridge {
  private active=new Map<string,Focus>()
  private queue=new Map<string,Focus>()
  private turns=new Map<string,Turn>()
  private answers=new Map<string,Suggestion>()
  private sequence=0
  constructor(private readonly log?:Logger){}
  private prune(){
    const now=Date.now()
    for(const [id,f] of this.active)if(f.expires<=now)this.detach(id,f.token)
    for(const store of [this.queue,this.turns])
      for(const [key,f] of store)if(f.expires<=now)store.delete(key)
  }
  private detach(id:string,token:string){
    if(this.active.get(id)?.token!==token)return
    this.active.delete(id)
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
      if(active && (active.token!==token||active.target.project!==selection.project||active.target.revision!==selection.revision))
        this.detach(sessionId,active.token)
      this.active.set(sessionId,{sessionId,token,target:selection,expires:Date.now()+60000})
    }else if(active?.token!==token)return {linked:false,reason:active?'other':'missing'}
    else active.expires=Date.now()+60000
    const answer=this.answers.get(sessionId)
    return {linked:true,answer:answer && answer.cursor>(cursor??0)?answer:undefined}
  }
  private resolve(session:string|undefined,ref:unknown){
    if(!session||typeof ref!=='string')return
    this.prune()
    const turn=this.turns.get(ref)
    if(turn?.sessionId===session && this.active.get(session)?.token===turn.token)return turn
  }
  readonly guard=(exec:Execution & {name:string;arguments?:{ref?:string}})=>{
    if(exec.name==='ppt_studio' && !this.resolve(sessionOf(exec.agent),exec.arguments?.ref))return expired
  }
  readonly tool={
    name:'ppt_studio',
    description: promptText.studio.toolDescription,
    parameters:{type:'object',required:['ref','action'],additionalProperties:false,properties:{
      ref:{type:'string'},action:{type:'string',enum:['context','edit','propose']},payload:{type:'string'}
    }},
    output:{schema:{type:'string'},render:(_:unknown,text:string)=>[{type:'text',text}]},
    execute:async(input:{ref:string;action:string;payload?:string},exec:Execution)=>{
      try{return await this.run(input,exec)}
      catch(error){
        this.log?.error('studio','tool failed',{
          action:input?.action,
          ref:typeof input?.ref==='string'?sessionTag(input.ref):undefined,
          session:sessionTag(sessionOf(exec.agent)),
          error,
        })
        throw error
      }
    }
  }
  private async run({ref,action,payload=''}:{ref:string;action:string;payload?:string},exec:Execution){
      exec.signal.throwIfAborted()
      const t=this.resolve(sessionOf(exec.agent),ref)
      if(!t){
        this.log?.warn('studio','tool rejected',{reason:'expired',ref:sessionTag(ref),session:sessionTag(sessionOf(exec.agent))})
        throw Error(expired)
      }
      const target=t.target
      if(action==='context'){
        t.read=true
        const {index,section,name,total,page,source,hasPicture,remarks,candidate}=target
        this.log?.debug('studio','context read',{
          ref:sessionTag(ref),session:sessionTag(t.sessionId),page:index+1,autoApply:!!target.autoApply,
        })
        return JSON.stringify({number:index+1,section,name,total,page,source,hasPicture,remarks,candidate,
          autoApply:!!target.autoApply})
      }
      if(!t.read || t.submitted)throw Error('请先读取本页，每轮只能提交一次候选。')
      if(typeof payload!=='string'||!payload.trim()||payload.length>52000)throw Error('改稿内容为空或过长')
      let proposed:unknown
      if(action==='edit'){
        const base=target.candidate?.[0]??target.page
        const result=localEdit({...blank(),...base},payload)
        if(!result || result[0].source)throw Error('请使用 propose 提交结构化改稿。来源须由讲者修改。')
        proposed=result.length===1 && target.candidate?.length===2?[result[0],target.candidate[1]]:result
      }else if(action==='propose')proposed=JSON.parse(payload)
      else throw Error('未知操作')
      if(!Array.isArray(proposed)||proposed.length<1||proposed.length>2||target.total+proposed.length-1>100)
        throw Error('仅可修改本页或拆成两页，整份项目不超过 100 页。')
      const pages=proposed.map(editable)
      const warnings:string[]=[]
      for(const [i,p] of pages.entries()){
        if(!p.title.trim() || (p.layout==='figure' && (i!==0||!target.hasPicture)))throw Error('标题为空或没有配图')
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
      if(f)this.queue.set(JSON.stringify([id,message.id]),{...f,expires:Date.now()+300000})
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
        '。'+prompt.pageScope!+'。'+fill(prompt.toolGate!)+'。'+prompt.safety!
      return {...decision,messages:[...decision.messages,{role:'user',id:randomUUID(),source:{kind:'ppt-studio'},content:[{type:'text',text}]}]}
    })
  }
}
