import {api} from '../workspace/transport'

// Leave HTTP/1.1 connections free for focus, unlink, results and other sessions.
let waiting=0
export function listenCommands(sessionId:string,token:string|undefined,active:()=>boolean,receive:()=>Promise<void>){
  let stopped=false,healthy=false,controller:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined
  function schedule(ms:number){if(!stopped)timer=setTimeout(check,ms)}
  async function check(){
    if(!active()||waiting>=2){schedule(250);return}
    const request=controller=new AbortController()
    const deadline=setTimeout(()=>request.abort(),6000)
    waiting++
    try{
      const {ready}=await api('studio-wait',{sessionId,token},request.signal)
      if(typeof ready!=='boolean')throw Error('通知不可用')
      healthy=true
      if(ready&&!stopped&&active())await receive()
      schedule(ready?20:100)
    }catch{
      healthy=false
      // Existing polls remain available during a host restart or mixed-version upgrade.
      schedule(30000)
    }finally{
      waiting--
      clearTimeout(deadline)
      controller=undefined
    }
  }
  void check()
  return {
    listening:()=>healthy&&!!controller,
    stop:()=>{stopped=true;clearTimeout(timer);controller?.abort()}
  }
}
