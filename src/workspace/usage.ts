export type UsageResponse={
  available:boolean;input?:number;cacheRead?:number;output?:number;total?:number;
  toolCalls?:number;cost?:number;currency?:string;model?:string;updatedAt?:number;reason?:string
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
