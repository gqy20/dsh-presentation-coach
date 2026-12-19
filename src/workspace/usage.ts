export type UsageResponse={
  available:boolean;input?:number;cacheRead?:number;output?:number;total?:number;
  toolCalls?:number;cost?:number;currency?:string;model?:string;updatedAt?:number;reason?:string
}

type Timeline={
  current?:{total?:number}
  humanInputs?:number;generatedAnswerTokens?:number;generatedReasoning?:number;generatedCallTokens?:number
  toolCalls?:number;lastModel?:string;model?:string
  requests?:Array<{cacheRead?:number;output?:number;user?:number}>
  costRead?:{usd?:number|null;ready?:boolean}
}

export function usageFromTimeline(state:unknown,updatedAt=Date.now()):UsageResponse{
  if(!state||typeof state!=='object')return {available:false,reason:'当前会话暂无用量数据'}
  const value=state as Timeline,requests=value.requests??[]
  const cacheRead=requests.reduce((sum,row)=>sum+(typeof row.cacheRead==='number'?row.cacheRead:0),0)
  const output=typeof value.generatedAnswerTokens==='number'?value.generatedAnswerTokens:
    requests.reduce((sum,row)=>sum+(typeof row.output==='number'?row.output:0),0)
  const input=typeof value.humanInputs==='number'?value.humanInputs:
    requests.reduce((sum,row)=>sum+(typeof row.user==='number'?row.user:0),0)
  const total=value.current?.total??(input+output+(value.generatedReasoning??0)+(value.generatedCallTokens??0))
  const cost=value.costRead?.ready&&typeof value.costRead.usd==='number'?value.costRead.usd:undefined
  return {available:true,input,cacheRead,output,total,toolCalls:value.toolCalls,cost,currency:cost===undefined?undefined:'USD',model:value.lastModel??value.model,updatedAt}
}

export function readUsage(service:unknown,sessionId:string,updatedAt=Date.now()):UsageResponse{
  if(!service||typeof service!=='object'||typeof (service as {stateOf?:unknown}).stateOf!=='function')
    return {available:false,reason:'宿主未提供 dsh-context 用量服务'}
  const state=(service as {stateOf:(name:'contextTimeline',sessionId:string)=>unknown}).stateOf('contextTimeline',sessionId)
  return usageFromTimeline(state,updatedAt)
}
