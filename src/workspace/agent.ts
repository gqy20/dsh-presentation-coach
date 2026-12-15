import { sessionOf, type AgentIdentity } from './session-id'
import {CoachError} from '../issues'
import { randomUUID } from 'node:crypto'
import { inspect, type Source } from './evidence'
import { instructions } from './definitions'
import { promptText } from '../prompts'

type Selection = {provider:string;model:string;reasoningEffort?:string}
type Scope = {tools:{restrict(filter:{allow:string[]}):unknown;register(tool:unknown):unknown}}
type UserMessage = { id:string; role:'user'; source:{kind:'user'}; content:{type:'text';text:string}[] }
type Handle = {agent:{followup(input:UserMessage):unknown;whenIdle():Promise<void>;cancel(reason:string):unknown};dispose():Promise<void>}
export type Native = {
  agents:{create(options:{sessionId:string;agentOptions:Selection;signal:AbortSignal;setup:(scope:Scope)=>void}):Promise<Handle>}
  agentDefaultModel:{currentSelection():Selection}
}
export type Study = {sources:Source[];question:string;quote:string;page:number;rules:string;discussion:unknown;reference?:string}
export type Activity = {action:string;ids:string[];at:number;query?:string}
export async function investigate(ctx:Native, input:Study, signal:AbortSignal) {
  const selection=ctx.agentDefaultModel.currentSelection()
  if (!selection?.provider || !selection.model) throw new CoachError('MODEL_NOT_CONFIGURED','请先在 DSH 选择默认模型。',{next:'stop'})
  const sessionId='coach-'+randomUUID()
  const activity:Activity[]=[]
  const opened = new Set<string>()
  let draft: {claims:unknown[]}|undefined
  let firstDraft: {claims:unknown[]}|undefined
  const {sources,...context}=input
  let firstSources:Source[]=[]
  const tool = {
    name:'coach_sources',
    description: promptText.research.toolDescription,
    parameters:{type:'object',additionalProperties:false,required:['action','value'],properties:{
      action:{type:'string',enum:['search','read','submit']},value:{type:'string'}}},
    output:{schema:{type:'string'},render:(_:unknown,text:string)=>[{type:'text',text}]},
    async execute({action,value}:{action:string;value:string},execution:{agent?:AgentIdentity;signal:AbortSignal}) {
      execution.signal.throwIfAborted()
      signal.throwIfAborted()
      if(sessionOf(execution.agent)!==sessionId || draft || activity.length>=16 || typeof value!=='string' || value.length>16000) throw Error('本次研读工具不可用')
      const event:Activity={action,ids:[],at:Date.now()}
      activity.push(event)
      if(action==='search') {
        const query=value.trim().toLowerCase().slice(0,100)
        event.query=query
        const terms=query.split(/\s+/).filter(Boolean)
        const hits=sources.filter(s=>terms.some(term=>s.text.toLowerCase().includes(term))).slice(0,20)
        event.ids=hits.map(s=>s.id)
        return JSON.stringify(hits.map(s=>{
          const pos=Math.min(...terms.map(t=>s.text.toLowerCase().indexOf(t)).filter(i=>i>=0))
          return {id:s.id,preview:s.text.slice(Math.max(0,pos-70),pos+140)}
        }))
      }
      if(action==='read') {
        const ids=value.split(/[,，\s]+/).slice(0,6)
        const pages=sources.filter(s=>ids.includes(s.id))
        event.ids=pages.map(s=>s.id)
        event.ids.forEach(id=>opened.add(id))
        return JSON.stringify(pages)
      }
      if(action!=='submit') throw Error('未知操作')
      const result=JSON.parse(value)
      const checks=inspect(sources.filter(s=>opened.has(s.id)),result?.claims)
      if(!Array.isArray(result?.claims) || result.claims.length>3) return '请提交至多三条 claims。'
      const rejected=checks.filter(c=>c.status==='unmatched')
      // Give the Agent a chance to repair missing evidence, without ever accepting an unread citation.
      event.ids=[...opened]
      if(rejected.length && !firstDraft) {
        firstDraft={claims:result.claims}
        firstSources=sources.filter(s=>opened.has(s.id))
        event.query=rejected.map(c=>c.reason).join('、')
        return JSON.stringify(rejected.map(({index,reason})=>({index,reason})))
      }
      draft={claims:result.claims}
      return '已收件。结束工具调用，回复“完成”。'
    }
  }
  const handle=await ctx.agents.create({sessionId,agentOptions:selection,signal,setup(scope){
    scope.tools.restrict({allow:[]})
    scope.tools.register(tool)
  }})
  const abort=()=>handle.agent.cancel('研读超时')
  signal.addEventListener('abort',abort,{once:true})
  try {
    signal.throwIfAborted()
    const prompt=[instructions.research,
      promptText.research.procedure!,
      promptText.research.dataIntro!,JSON.stringify({...context,slides:sources.filter(s=>s.id.startsWith('P')).length,
        paragraphs:sources.filter(s=>s.id.startsWith('R')).length})].join('\n')
    // The 0.3 transport serializes identified messages, not partial inbox inputs.
    await handle.agent.followup({id:randomUUID(),role:'user',source:{kind:'user'},content:[{type:'text',text:prompt}]})
    await handle.agent.whenIdle()
    signal.throwIfAborted()
    if(!draft && firstDraft) return {proposal:firstDraft,sources:firstSources,activity,sessionId,selection}
    if(!draft) throw new CoachError('RESEARCH_NO_RESULT','DSH 研读结束，未收到可核查结论。请检查模型连接、会话轨迹和工具调用记录。',{next:'check_status'})
    return {proposal:draft,sources:sources.filter(s=>opened.has(s.id)),activity,sessionId,selection}
  } catch(error) {
    if(signal.aborted)throw new CoachError('RESEARCH_TIMEOUT','研读超时，请检查默认模型连接',{next:'check_status'})
    throw error
  } finally {
    signal.removeEventListener('abort',abort)
    await handle.dispose()
  }
}

/** Ask one follow-up question through the session's default model and channel. */
export async function askWithAgent(ctx:Native, input:unknown, signal:AbortSignal) {
  const selection=ctx.agentDefaultModel.currentSelection()
  if (!selection?.provider || !selection.model) throw new CoachError('MODEL_NOT_CONFIGURED','请先在 DSH 选择默认模型。',{next:'stop'})
  const sessionId='coach-question-'+randomUUID()
  let result:{question:string;updates:unknown}|undefined
  const tool={
    name:'coach_question',
    description: promptText.question.toolDescription,
    parameters:{type:'object',additionalProperties:false,required:['question','updates'],properties:{
      question:{type:'string'},updates:{type:'array',items:{type:'object'}}}},
    output:{schema:{type:'string'},render:(_:unknown,text:string)=>[{type:'text',text}]},
    async execute(value:{question?:unknown;updates?:unknown},execution:{agent?:AgentIdentity;signal:AbortSignal}) {
      execution.signal.throwIfAborted()
      signal.throwIfAborted()
      if(sessionOf(execution.agent)!==sessionId || result)throw Error('本次追问工具不可用')
      if(typeof value?.question!=='string' || !Array.isArray(value.updates))throw Error('追问结果格式无效')
      result={question:value.question,updates:value.updates}
      return '已收件。结束工具调用，回复“完成”。'
    }
  }
  const handle=await ctx.agents.create({sessionId,agentOptions:selection,signal,setup(scope){
    scope.tools.restrict({allow:[]})
    scope.tools.register(tool)
  }})
  const abort=()=>handle.agent.cancel('追问超时')
  signal.addEventListener('abort',abort,{once:true})
  try {
    signal.throwIfAborted()
    const prompt=[instructions.question,
      promptText.question.dataIntro!,JSON.stringify(input)].join('\n')
    await handle.agent.followup({id:randomUUID(),role:'user',source:{kind:'user'},content:[{type:'text',text:prompt}]})
    await handle.agent.whenIdle()
    signal.throwIfAborted()
    return {...(result??{question:'',updates:[]}),selection}
  } catch(error) {
    if(signal.aborted)throw new CoachError('QUESTION_TIMEOUT','追问超时，本句不追问',{next:'stop'})
    throw error
  } finally {
    signal.removeEventListener('abort',abort)
    await handle.dispose()
  }
}

/** Review one claim in isolation through the session's default model and channel. */
export async function reviewWithAgent(ctx:Native, claim:unknown, signal:AbortSignal) {
  const selection=ctx.agentDefaultModel.currentSelection()
  if (!selection?.provider || !selection.model) throw new CoachError('MODEL_NOT_CONFIGURED','请先在 DSH 选择默认模型。',{next:'stop'})
  const sessionId='coach-review-'+randomUUID()
  let result:unknown
  const tool={
    name:'coach_review',
    description: promptText.review.toolDescription,
    parameters:{type:'object',additionalProperties:false,required:['decisions'],properties:{decisions:{type:'array',items:{type:'object'}}}},
    output:{schema:{type:'string'},render:(_:unknown,text:string)=>[{type:'text',text}]},
    async execute(value:{decisions?:unknown},execution:{agent?:AgentIdentity;signal:AbortSignal}) {
      execution.signal.throwIfAborted()
      signal.throwIfAborted()
      if(sessionOf(execution.agent)!==sessionId || result!==undefined)throw Error('本次核查工具不可用')
      if(!Array.isArray(value?.decisions))throw Error('核查结果格式无效')
      result=value.decisions
      return '已收件。结束工具调用，回复“完成”。'
    }
  }
  const handle=await ctx.agents.create({sessionId,agentOptions:selection,signal,setup(scope){
    scope.tools.restrict({allow:[]})
    scope.tools.register(tool)
  }})
  const abort=()=>handle.agent.cancel('核查超时')
  signal.addEventListener('abort',abort,{once:true})
  try {
    signal.throwIfAborted()
    const prompt=[instructions.review,
      promptText.review.instruction!,
      JSON.stringify(claim)].join('\n')
    await handle.agent.followup({id:randomUUID(),role:'user',source:{kind:'user'},content:[{type:'text',text:prompt}]})
    await handle.agent.whenIdle()
    signal.throwIfAborted()
    if(result===undefined)throw new CoachError('REVIEW_NO_RESULT','核查未返回结果',{next:'check_status'})
    return result
  } catch(error) {
    if(signal.aborted)throw new CoachError('REVIEW_TIMEOUT','核查超时，请人工复核',{next:'stop'})
    throw error
  } finally {
    signal.removeEventListener('abort',abort)
    await handle.dispose()
  }
}
