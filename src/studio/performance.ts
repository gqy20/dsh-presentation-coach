import type {Deck} from './model'
type Fields=Record<string,string|number|boolean|undefined>
const pending:Fields[]=[]
let timer:ReturnType<typeof setTimeout>|undefined
function flush(){
  clearTimeout(timer);timer=undefined
  if(!pending.length)return
  const body=JSON.stringify(pending.splice(0,40))
  void fetch('/dsh-presentation-coach/workspace/performance',{method:'POST',keepalive:true,
    headers:{'x-presentation-coach':'1'},body}).catch(()=>{})
}
if(typeof window!=='undefined')window.addEventListener('pagehide',flush)
export function startMetric(operation:string,project?:string,deck?:Deck){
  const start=performance.now()
  return (success:boolean,fields:Fields={})=>{
    pending.push({operation,project,success,operationId:crypto.randomUUID(),durationMs:performance.now()-start,
      pages:deck?.pages.length,...fields})
    if(pending.length>=40||operation.startsWith('export.')||!success)flush()
    else timer??=setTimeout(flush,500)
  }
}
export function measuredSync<T>(operation:string,fn:()=>T,project?:string,deck?:Deck,traceId?:string){
  const finish=startMetric(operation,project,deck)
  try{const value=fn();finish(true,{traceId});return value}
  catch(error){finish(false,{traceId});throw error}
}
export async function measured<T>(operation:string,fn:()=>Promise<T>,project?:string,deck?:Deck,traceId?:string){
  const finish=startMetric(operation,project,deck)
  try{const result=await fn();finish(true,{traceId});return result}
  catch(error){finish(false,{traceId});throw error}
}
