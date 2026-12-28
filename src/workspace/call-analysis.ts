import {createHash} from 'node:crypto'

const actions=new Set(['projects','examples','openProject','duplicate','capabilities','elements','audit','preview','styles','rules','templates','open','create','help','status','read','context','outline','edit','propose','batch','export'])
const otherTools=new Set(['read','grep','glob','cordis_inspect','pwsh','read_image','bash','web_search','web_fetch','plugin_manager','job_output','edit','write','apply_patch','cua_run_code','skill','subagent','subagent_fork','send_message','timeline_pull','timeline_tree','timeline_tasks','timeline_read','present'])
export function toolName(name:string,action?:string){
  return name==='ppt_studio'?'ppt.'+(action&&actions.has(action)?action:'other'):otherTools.has(name)?name:'other'
}
const codes=new Set(['REF_EXPIRED','REF_SUPERSEDED','REF_REVOKED','REF_MISSING','SCOPE_CHANGED','SCOPE_DENIED','PERMISSION_DENIED','REVISION_CONFLICT','BATCH_VALIDATION_FAILED','INVALID_FIELDS','INVALID_JSON','INVALID_PAGE','PANEL_FAILED','PANEL_OFFLINE','NO_CHANGE','SAVE_FAILED','STORAGE_FULL','CANDIDATE_EXPIRED','CANDIDATE_MISSING','CANDIDATE_INVALID','CANDIDATE_STALE','CANDIDATE_CONFLICT','REQUEST_FAILED'])
export function failureCode(value:unknown,text:string){
  return typeof value==='string'&&codes.has(value)?value:/REF_EXPIRED|没有本轮有效的 PPT 引用/.test(text)?'REF_EXPIRED':'UNKNOWN'
}
function parse(value?:string){try{return value?JSON.parse(value):null}catch{return null}}
function elapsed(start?:number,end?:number){
  if(start!==undefined&&end!==undefined&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>=start)return end-start
}
export function stats(samples:(number|undefined)[]){
  const sorted=samples.filter((v):v is number=>v!==undefined&&Number.isFinite(v)&&v>=0).sort((a,b)=>a-b)
  const n=sorted.length
  return {count:n,totalMs:n?sorted.reduce((s,v)=>s+v,0):null,medianMs:n?(sorted[(n-1)>>1]+sorted[n>>1])/2:null,
    p95Ms:sorted[Math.ceil(.95*n)-1]??null,maxMs:sorted[n-1]??null}
}
type Id=string|number
type Stream={type:string;index:number;time0:number;id:Id;time:number;chunk?:{type:string;index:number;id:Id}}
type Event={type:string;time?:number;data:{turn:number;step:number;name:string;stream?:Stream[];callId:Id;arguments?:string;error?:unknown;
  message?:{toolCallId:Id;isError?:boolean;content?:{text?:string}[]}}}
type Call={name:string;turn:number;step?:number;chars:number;generationMs?:number;dispatchMs?:number;executionMs?:number;stepMs?:number;error?:string;retry?:boolean;repeated?:boolean}
type Pending={call:Call;start?:number;stepStart?:number}
type Trace={traceId?:string;tool?:string;durationMs?:number;at:string}

// Only numbers and allow-listed labels leave this collector. Never retain stream fragments or slide text.
export class CallAnalysis {
  private pending=new Map<Id,Pending>()
  private streams=new Map<Id,number|undefined>()
  private step?:{turn:number;step:number;start?:number;ready?:number}
  private calls=new Map<string,Call[]>()
  private previews=new Map<number,number>()
  private seen=new Set<string>()
  private candidates=new Set<string>()
  private previewReplays=0
  private pptOnly=false
  private traces:Trace[]
  private matches=new Map<string,Call|null>()
  constructor(pptOnly=false,traces:Trace[]=[]){this.pptOnly=pptOnly;this.traces=traces}
  add({type,time,data}:Event){
    if(!data||!Number.isSafeInteger(data.turn))return
    const {turn,step}=data
    if(type==='step/start'){
      this.step={turn,step,start:time};this.streams.clear()
    }else if(type==='assistant/message'){
      if(this.step?.turn!==turn||this.step.step!==step)this.step={turn,step}
      this.step.ready=time
      this.streams.clear()
      const starts=new Map<number,{id:Id;start:number}>()
      for(const part of data.stream??[]){
        const chunk=part.chunk
        if(part.type==='tool-call-chunks'&&!starts.has(part.index))starts.set(part.index,{id:part.id,start:part.time0})
        if(chunk?.type==='tool-call-delta'&&!starts.has(chunk.index))starts.set(chunk.index,{id:chunk.id,start:part.time})
        if(chunk?.type==='block-end'){
          const block=starts.get(chunk.index)
          if(block)this.streams.set(block.id,elapsed(block.start,part.time))
          starts.delete(chunk.index)
        }
      }
    }else if(type==='tool/call'){
      const ppt=data.name==='ppt_studio'
      if(!ppt&&this.pptOnly)return
      const args=ppt?parse(data.arguments):null,name=toolName(data.name,args?.action)
      const current=this.step?.turn===turn&&this.step.step===step?this.step:undefined
      const call:Call={name,turn,step:Number.isSafeInteger(step)?step:undefined,chars:data.arguments?.length??0,
        generationMs:current?this.streams.get(data.callId):undefined,dispatchMs:elapsed(current?.ready,time)}
      if(typeof args?.payload==='string'){
        const payload=parse(args.payload)
        if(name==='ppt.preview'){
          const numbers=Array.isArray(payload?.pages)?payload.pages:[payload?.number]
          for(const n of new Set<number>(numbers))if(Number.isInteger(n)&&n>0&&n<=100)this.previews.set(n,(this.previews.get(n)??0)+1)
        }
        if((name==='ppt.preview'||name==='ppt.batch')&&payload&&typeof payload==='object'&&!Array.isArray(payload)){
          const candidate={...payload}
          if(name==='ppt.preview')for(const key of ['number','pages','mode','columns','since','compact'])delete candidate[key]
          if(Object.keys(candidate).length){
            const key=createHash('sha256').update(JSON.stringify(candidate)).digest('hex')
            if(name==='ppt.preview')this.candidates.add(key)
            else if(this.candidates.has(key))this.previewReplays++
          }
        }
        if(name==='ppt.batch'&&payload?.retry===true)call.retry=true
        if(args.payload){
          const hash=createHash('sha256').update(name).update('\0').update(args.payload).digest('hex')
          if(this.seen.has(hash))call.repeated=true
          this.seen.add(hash)
        }
      }
      if(!this.calls.has(name))this.calls.set(name,[])
      this.calls.get(name)!.push(call)
      this.pending.set(data.callId,{call,start:time,stepStart:current?.start})
    }else if(type==='tool/result'&&data.message){
      const message=data.message,entry=this.pending.get(message.toolCallId)
      if(!entry)return
      this.pending.delete(message.toolCallId)
      const {call,start,stepStart}=entry
      call.executionMs=elapsed(start,time);call.stepMs=elapsed(stepStart,time)
      // A successful tool response has no trace id. Match only unambiguous, fully nested intervals.
      if(start!=null&&time!=null&&this.traces.length){
        const matches=this.traces.filter(row=>{
          if(!row.traceId||`ppt.${row.tool}`!==call.name||row.durationMs==null)return false
          const end=Date.parse(row.at)
          return end<=time&&end-row.durationMs>=start
        })
        for(const {traceId} of matches)if(traceId)this.matches.set(traceId,matches.length===1&&!this.matches.has(traceId)?call:null)
      }
      const text=call.name.startsWith('ppt.')?message.content?.map(b=>b.text??'').join('')??'':''
      const result=parse(text.replace(/^Error:\s*/,''))
      if(data.error||message.isError||/^Error:/.test(text)||result?.code)call.error=failureCode(result?.code,text)
    }
  }
  report(){
    const tools=Array.from(this.calls,([name,calls])=>({name,calls:calls.length,errors:calls.filter(c=>c.error).length,
      chars:calls.reduce((s,c)=>s+c.chars,0),repeated:calls.filter(c=>c.repeated).length,retries:calls.filter(c=>c.retry).length,
      generation:stats(calls.map(c=>c.generationMs)),dispatch:stats(calls.map(c=>c.dispatchMs)),execution:stats(calls.map(c=>c.executionMs)),step:stats(calls.map(c=>c.stepMs))}))
    const ppt=[...this.calls.values()].flat().filter(c=>c.name.startsWith('ppt.'))
    const errorCounts:Record<string,number>={}
    for(const {error} of ppt)if(error)errorCounts[error]=(errorCounts[error]??0)+1
    const slowest=(field:'generationMs'|'executionMs')=>ppt.filter(c=>c[field]!==undefined).sort((a,b)=>b[field]!-a[field]!).slice(0,10)
    return {tools,ppt:ppt.length,generation:stats(ppt.map(c=>c.generationMs)),execution:stats(ppt.map(c=>c.executionMs)),
      matched:Object.fromEntries([...this.matches].filter(([,call])=>call)),
      repeatedPreviews:[...this.previews].filter(([,n])=>n>1).sort((a,b)=>b[1]-a[1]),slowGeneration:slowest('generationMs'),slowExecution:slowest('executionMs'),
      previewReplays:this.previewReplays,errorCounts,failures:ppt.filter(c=>c.error).slice(-20).reverse()}
  }
}
export type Analysis=ReturnType<CallAnalysis['report']>
export function sessionAnalysis(events:readonly Event[],traces:Trace[]=[]){
  const analysis=new CallAnalysis(true,traces)
  for(const event of events)analysis.add(event)
  return analysis.report()
}
