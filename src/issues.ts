export type Detail={code:string;message:string;page?:number;field?:string;actual?:number;allowed?:readonly (number|string)[]}
type Next='correct'|'retry_batch'|'new_turn'|'check_status'|'stop'|'read'
type Options=Partial<Omit<Detail,'code'|'message'>>&{next?:Next;issues?:Detail[];count?:number;help?:string;requestId?:string}
export class CoachError extends Error {
  constructor(readonly code:string,message:string,readonly options:Options={}){super(message)}
  report(traceId?:string){
    const next=this.options.next??'correct'
    return {code:this.code,message:this.message.slice(0,400),...this.options,next,retryable:next==='correct'||next==='retry_batch',traceId}
  }
}

export function problem(error:unknown,code='REQUEST_FAILED'){
  if(error instanceof CoachError)return error
  if(error instanceof SyntaxError)return new CoachError(code,'返回数据格式异常，请核对操作状态',{next:'check_status'})
  return new CoachError(code,error instanceof Error?error.message:'操作失败',{next:'check_status'})
}

export function validation(details:Detail[]){
  if(!details.length)return
  const issues=details.slice(0,8).map(item=>({...item,message:item.message.slice(0,120)}))
  const first=issues[0]
  throw new CoachError('BATCH_VALIDATION_FAILED',`第 ${first.page} 页 · ${first.message}。共 ${details.length} 项，请修正后重新提交`,{issues,count:details.length})
}

export function pageIssue(error:unknown,page:number,field?:string):Detail{
  const issue=problem(error,'INVALID_PAGE')
  const {actual,allowed}=issue.options
  return {page,field:issue.options.field??field,code:issue.code,message:issue.message,actual,allowed}
}

export function panelProblem(data:unknown,message:string){
  const row=data as ReturnType<CoachError['report']>|undefined
  if(!row||typeof row.code!=='string'||!/^[A-Z][A-Z0-9_]{1,47}$/.test(row.code))return new CoachError('PANEL_FAILED',message,{next:'check_status'})
  const next=row.next==='correct'&&!['BATCH_VALIDATION_FAILED','NO_CHANGE'].includes(row.code)?'check_status':
    ['correct','new_turn','stop','read'].includes(row.next)?row.next:'check_status'
  const issues=Array.isArray(row.issues)?row.issues.slice(0,8).filter(item=>item&&Number.isInteger(item.page)&&typeof item.message==='string'&&typeof item.code==='string'):undefined
  return new CoachError(row.code,message,{next,issues,count:Number.isInteger(row.count)?row.count:undefined,field:row.field,page:Number.isInteger(row.page)?row.page:undefined,actual:row.actual,allowed:row.allowed,help:row.help})
}
