import { useEffect } from 'react'
import type { Session } from '../studio/Conversation'
import type { WorkStatus } from './session-activity'

export function useSessionWork(session:Session|undefined, key:string, text:string, status:WorkStatus='running'){
  useEffect(()=>{
    if(session&&text)return session.publish(key,status,text)
  },[session,key,status,text])
}
export function Progress({text}:{text:string}){
  if(!text)return null
  return <div className="coach-progress" role="status">
    <span>{text}</span><progress aria-label={text}/>
  </div>
}
