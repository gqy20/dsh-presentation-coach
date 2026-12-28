export type UsageResponse={
  available:boolean;input?:number;cacheRead?:number;output?:number;total?:number;
  toolCalls?:number;cost?:number;currency?:string;model?:string;updatedAt?:number;reason?:string
  reported?:number;requests?:number
}

type Timeline={
  current?:{total?:number}
  toolCalls?:number;lastModel?:string;model?:string
  requests?:Array<{cacheRead?:number;output?:number;prompt?:number}>
  cost?:Record<string,Record<string,Partial<Record<'peak'|'off',{uncached:number;cacheRead:number;cacheWrite:number;output:number}>>>>
  costRead?:{usd?:number|null;ready?:boolean}
}

export function usageFromTimeline(state:unknown,updatedAt=Date.now()):UsageResponse{
  if(!state||typeof state!=='object')return {available:false,reason:'暂无用量数据'}
  const value=state as Timeline
  const buckets=Object.values(value.cost??{}).flatMap(provider=>Object.values(provider).flatMap(model=>Object.values(model)))
  const rows=buckets.length?buckets.map(row=>({...row,prompt:row.uncached+row.cacheRead+row.cacheWrite})):
    Array.isArray(value.requests)?value.requests:[]
  function sum(key:'cacheRead'|'output'|'prompt'){
    if(!rows.length)return
    let result=0
    for(const row of rows){
      const n=row?.[key]
      if(typeof n!=='number'||!Number.isFinite(n)||n<0)return
      result+=n
    }
    return result
  }
  const cacheRead=sum('cacheRead'),output=sum('output'),input=sum('prompt')
  const total=value.current?.total
  if([input,output,cacheRead,total,value.toolCalls].every(n=>n===undefined))return {available:false,reason:'暂无用量数据'}
  const cost=value.costRead?.ready&&typeof value.costRead.usd==='number'?value.costRead.usd:undefined
  return {available:true,input,cacheRead,output,total,toolCalls:value.toolCalls,cost,currency:cost===undefined?undefined:'USD',model:value.lastModel??value.model,updatedAt}
}

export function readUsage(service:unknown,sessionId:string,updatedAt=Date.now()):UsageResponse{
  if(!service||typeof service!=='object'||typeof (service as {stateOf?:unknown}).stateOf!=='function')
    return {available:false,reason:'宿主未提供 dsh-context 用量服务'}
  const state=(service as {stateOf:(name:'contextTimeline',sessionId:string)=>unknown}).stateOf('contextTimeline',sessionId)
  return usageFromTimeline(state,updatedAt)
}

type UsageEvent={type:string;data?:unknown}
const count=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0

export function usageFromEvents(events:readonly UsageEvent[],updatedAt=Date.now()):UsageResponse{
  let input=0,output=0,cacheRead=0,toolCalls=0,requests=0,reported=0,hasCache=false
  for(const event of events){
    if(event.type==='tool/call')toolCalls++
    if(event.type!=='assistant/message')continue
    requests++
    const usage=(event.data as {usage?:Record<string,unknown>}|undefined)?.usage
    if(!usage)continue
    const {inputTokens,outputTokens,cacheReadTokens:read=0,cacheWriteTokens:write=0}=usage
    if(!count(inputTokens)||!count(outputTokens)||!count(read)||!count(write))continue
    // DSH records cache hits separately. Match the timeline's inclusive prompt count.
    input+=inputTokens+read+write
    output+=outputTokens
    cacheRead+=read
    hasCache ||= usage.cacheReadTokens!==undefined
    reported++
  }
  if(!reported)return {available:false,toolCalls,reason:requests?'当前模型未提供用量':'暂无统计'}
  return {available:true,input,output,cacheRead:hasCache?cacheRead:undefined,toolCalls,reported,requests,updatedAt}
}

export function sessionUsage(service:unknown,sessionId:string,events?:readonly UsageEvent[],updatedAt=Date.now()):UsageResponse{
  let projected:UsageResponse|undefined
  try{projected=readUsage(service,sessionId,updatedAt)}catch{/* Optional projection may be offline. */}
  if(projected?.available&&count(projected.input)&&count(projected.output))return projected
  if(events){
    const usage=usageFromEvents(events,updatedAt)
    if(usage.available&&projected?.available)return {...projected,...usage}
    if(usage.available||!projected?.available)return usage
  }
  return projected?.available?projected:{available:false,reason:'用量服务暂不可用'}
}
