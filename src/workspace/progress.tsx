import { useEffect, useState } from 'react'
import type { Session } from '../studio/Conversation'
import type { WorkStatus } from './session-activity'

export function useSessionWork(session:Session|undefined, key:string, text:string, status:WorkStatus='running'){
  useEffect(()=>{
    if(session&&text)return session.publish(key,status,text)
  },[session,key,status,text])
}
const progressDelay=400
const resultDuration=2200

type Confirmation={text:string;applied?:boolean}
export function useConfirmation(){
  const [confirmation,setConfirmation]=useState<Confirmation>()
  useEffect(()=>{
    if(!confirmation)return
    const timer=setTimeout(()=>setConfirmation(undefined),resultDuration)
    return ()=>clearTimeout(timer)
  },[confirmation])
  return [confirmation,setConfirmation] as const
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
    const timer=setTimeout(()=>show(progress),progressDelay)
    return ()=>clearTimeout(timer)
  },[progress])
  const text=error||(progress?(running===progress?progress:''):result)
  if(!text)return null
  return <div className="coach-feedback" role={error?'alert':'status'} aria-atomic="true">
    {!error&&progress&&<i aria-hidden="true"/>}
    {error&&<b aria-hidden="true">!</b>}
    <span>{text}</span>
    {error&&(retry?<button type="button" disabled={!!progress} onClick={retry}>重试保存</button>:
      <button type="button" aria-label="关闭提示" onClick={dismiss}>×</button>)}
  </div>
}
