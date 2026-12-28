import {useEffect, useLayoutEffect, useRef} from 'react'
import {api,pause} from '../workspace/transport'
import {problem} from '../issues'
import type {Launch} from './commands'
import {listenCommands} from './command-notices'

type Receive=(command:Launch)=>Promise<string>
const panels=new Map<string,Receive>()
export function useStudioPanel(sessionId:string|undefined,receive:Receive){
  const latest=useRef(receive)
  useLayoutEffect(()=>{latest.current=receive})
  useLayoutEffect(()=>{
    if(!sessionId)return
    const receiver:Receive=command=>latest.current(command)
    panels.set(sessionId,receiver)
    return ()=>{if(panels.get(sessionId)===receiver)panels.delete(sessionId)}
  },[sessionId])
}

export async function acknowledge(sessionId:string,id:string,apply:()=>Promise<string>){
  let status:string|undefined,issue
  try{status=await apply()}catch(reason){issue=problem(reason,'PANEL_FAILED').report()}
  const result=await api('studio-result',{sessionId,id,status,error:issue?(issue.message||'右栏操作失败'):undefined,issue})
  if(!result.ok)throw Error('回执已过期，请核对项目状态')
}

export function useStudioLauncher(sessionId:string,open:()=>void,running:()=>boolean){
  const latest=useRef({open,running})
  latest.current={open,running}
  useEffect(()=>{
    let disposed=false,polling=false
    async function receive(){
      if(disposed||polling||!latest.current.running())return
      polling=true
      try{
        const {command}=await api('studio-command',{sessionId}) as {command?:Launch&{id:string}}
        if(!command)return
        await acknowledge(sessionId,command.id,async()=>{
          if(disposed)throw Error('已切换会话，请重新发送')
          latest.current.open()
          const until=Date.now()+7000
          while(!disposed&&Date.now()<until){
            const handle=panels.get(sessionId)
            if(handle)return handle(command)
            await pause(100)
          }
          throw Error('PPT 制作未就绪，请检查本会话是否正在试讲')
        })
      }catch{}finally{polling=false}
    }
    void receive()
    const notices=listenCommands(sessionId,undefined,()=>!polling&&latest.current.running(),receive)
    let ticks=0
    const timer=setInterval(()=>{if(!notices.listening()||++ticks%4===0)void receive()},1500)
    return ()=>{disposed=true;notices.stop();clearInterval(timer)}
  },[sessionId])
}
