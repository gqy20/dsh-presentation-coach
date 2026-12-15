import { useEffect, useState } from 'react'
import type { Session } from '../studio/Conversation'
import type { WorkStatus } from './session-activity'

export function useSessionWork(session:Session|undefined, key:string, text:string, status:WorkStatus='running'){
  useEffect(()=>{
    if(session&&text)return session.publish(key,status,text)
  },[session,key,status,text])
}
export type FeedbackProps={
  progress:string
  error:string
  dismiss:()=>void
  retry?:()=>void
  result?:string
}

export function Feedback({progress,error,dismiss,retry,result}:FeedbackProps){
  const [running,show]=useState('')
  useEffect(()=>{
    if(!progress){show('');return}
    const timer=setTimeout(()=>show(progress),400)
    return ()=>clearTimeout(timer)
  },[progress])
  if(error)return <div className="coach-feedback" role="alert">
    <span>{error}</span>
    {retry?<button type="button" disabled={!!progress} onClick={retry}>重试保存</button>:
      <button type="button" aria-label="关闭提示" onClick={dismiss}>×</button>}
  </div>
  const text=progress?(running===progress?progress:''):result
  if(!text)return null
  return <div className="coach-feedback" role="status">
    {progress&&<i aria-hidden="true"/>}
    <span>{text}</span>
  </div>
}
