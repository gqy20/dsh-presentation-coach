import { useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore } from 'react'
import type {Reference} from './elements'
import { Icon } from './Tools'
import { api } from '../workspace/transport'
import {listenCommands} from './command-notices'
import type { Selection,Suggestion } from './agent'
import type {LinkControl} from './Scope'

export type Session={sessionId:string;open:()=>void;publish:(key:string,status:'running'|'attention',text:string)=>()=>void;watch:(listener:(running:boolean)=>void)=>(()=>void)|undefined}
export type Quotes={consume:(keys:string[])=>void;references:Reference[];locate:(ref:Reference)=>void;remove:(ref:Reference)=>void;clear:()=>void;focusRequest:{current?:{key:string;source:Element}}}
type Hint={text:string;unlink:()=>void;quotes?:Quotes}
const hints=new Map<string,Hint>()
const watchers=new Set<()=>void>()
function subscribe(fn:()=>void){watchers.add(fn);return ()=>{watchers.delete(fn)}}
function show(id:string,item?:Hint){
  if(item)hints.set(id,item)
  else hints.delete(id)
  for(const fn of watchers)fn()
}
export function Hint({sessionId}:{sessionId:string}){
  const hint=useSyncExternalStore(subscribe,()=>hints.get(sessionId))
  const strip=useRef<HTMLSpanElement>(null)
  const caret=useRef<Range|undefined>(undefined)
  useLayoutEffect(()=>{
    const input=strip.current?.closest('[data-composer-card]')?.querySelector<HTMLElement>('[data-composer-input][contenteditable="true"]')
    if(!input)return
    const remember=()=>{
      const selection=window.getSelection()
      caret.current=selection?.rangeCount&&input.contains(selection.anchorNode)&&input.contains(selection.focusNode)?selection.getRangeAt(0).cloneRange():undefined
    }
    input.addEventListener('blur',remember)
    const quotes=hint?.quotes,request=quotes?.focusRequest.current
    if(quotes&&request&&quotes.references.some(ref=>ref.key===request.key)){
      quotes.focusRequest.current=undefined
      if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
        strip.current?.lastElementChild?.previousElementSibling?.animate([{opacity:.4},{opacity:1}],{duration:140})
      }
      if(document.activeElement===request.source&&input.getClientRects().length&&!input.closest('[inert]')){
        const saved=caret.current
        input.focus({preventScroll:true})
        if(saved&&input.contains(saved.commonAncestorContainer)){
          const selection=window.getSelection()
          selection?.removeAllRanges();selection?.addRange(saved)
        }
      }
    }
    return ()=>input.removeEventListener('blur',remember)
  },[hint])
  if(!hint)return null
  return <span ref={strip} style={{display:'flex',alignItems:'center',gap:4,maxWidth:'100%',overflowX:'auto'}}>
    {hint.quotes?.references.map((ref,index)=><span key={ref.key??index} style={{display:'inline-flex',whiteSpace:'nowrap',background:'#e6f3ec',borderRadius:10}}>
      <button style={{border:0,color:'#185840',background:'none',cursor:'pointer'}} onClick={()=>hint.quotes?.locate(ref)}>第{ref.number}页 · {ref.label}</button>
      <button aria-label={'移除引用 '+(index+1)} style={{border:0,color:'#185840',background:'none',cursor:'pointer'}} onClick={()=>hint.quotes?.remove(ref)}>×</button>
    </span>)}
    <span style={{display:'inline-flex',alignItems:'center',background:'#e6f3ec',color:'#185840',fontSize:12,
      borderRadius:999,paddingLeft:9,whiteSpace:'nowrap',fontVariantNumeric:'tabular-nums',flexShrink:0}}>
      {hint.text}
      <button type="button" aria-label={'解除关联 · '+hint.text} title="解除关联，保留已输入的文字"
        onClick={hint.unlink} style={{display:'grid',placeItems:'center',width:26,height:26,border:0,background:'transparent',color:'inherit',cursor:'pointer'}}><Icon name="close" size={13}/></button>
    </span></span>
}

// An old bundle's queued suspend must finish before its replacement resumes.
// Share only in-flight work within this document, never across browser tabs.
const queueKey=Symbol.for('dsh-presentation-coach.focusQueue')
const pending=(globalThis as typeof globalThis & {[queueKey]?:Map<string,Promise<unknown>>})[queueKey]??=new Map<string,Promise<unknown>>()
function send(id:string,payload:object,valid?:()=>boolean){
  // Bound every turn in the queue. A timeout refreshes focus only; commands
  // already claimed by the host are never reissued by the transport.
  const timeout='suspend' in payload?1500:'target' in payload?5000:2500
  const start=async()=>valid&&!valid()?undefined:api('studio-focus',payload,AbortSignal.timeout(timeout))
  const prior=pending.get(id)
  const task=prior?prior.then(start,start):start()
  pending.set(id,task)
  const done=()=>{if(pending.get(id)===task)pending.delete(id)}
  void task.then(done,done)
  return task
}
// Clear only the retired token. Don't wait behind a stalled snapshot or
// re-enable the panel when the network comes back.
async function revoke(base:{sessionId:string;token:string}){
  for(const delay of [0,500,1500,4000,8000,16000,24000]){
    if(delay)await new Promise<void>(resolve=>setTimeout(resolve,delay))
    try{await api('studio-focus',{...base,clear:true},AbortSignal.timeout(2500));return}
    catch{/* The host lease also expires if this tab closes. */}
  }
}
export function useConversation(session:Session|undefined, target:Selection,disabled:boolean,
  receive:(suggestion:Suggestion)=>void,quotes:Quotes|undefined,control:LinkControl){
  const quoteRef=useRef(quotes)
  quoteRef.current=quotes
  const {token,explicit}=control,enabled=!!token
  const latestControl=useRef(control)
  latestControl.current=control
  const [activatedSession,activate]=useState<string>()
  const [state,status]=useState<'linking'|'active'|'failed'|'other'>('linking')
  const anchor=useRef<HTMLDivElement>(null)
  const id=session?.sessionId
  const activated=!!id&&activatedSession===id
  const latest=useRef(receive)
  latest.current=receive
  const allowed=useMemo(()=>({current:false}),[id,token])
  const references=target.references?.filter(ref=>target.scope==='all'||(target.scope==='selected'?
    target.snapshots?.some(page=>page.number===ref.number):ref.number===target.index+1))
  const identity=JSON.stringify({...target,references})
  const push=useRef<((s:string,paused:boolean)=>void)|undefined>(undefined)
  const disconnect=useRef<(()=>void)|undefined>(undefined)
  const running=useRef(false)
  useEffect(()=>{
    // Wait for useProjectLink to restore the page, not for a collapsed dock
    // to enter the viewport. A validated token is still required below.
    if(id&&!activated)activate(id)
  },[id,activated])
  useEffect(()=>{
    if(!session)return
    return session.watch(next=>{running.current=next})
  },[session])
  useLayoutEffect(()=>{
    if(!id||!token||!activated)return
    const base={sessionId:id,token}
    let disposed=false,serial=0,cursor=0,polling=false,owned=true,connecting=false
    let currentTarget='',revision='',paused=true,hidden=false,started=false
    let holding=!navigator.locks,release:(()=>void)|undefined
    let label:Hint|undefined
    let failures=0,retryAt=0,lastPause=0,instance=''
    const failed=()=>{
      retryAt=Date.now()+Math.min(8000,450*2**Math.min(failures++,5))
      status('failed')
      if(label&&hints.get(id)===label){
        label={text:'PPT · 正在重连',unlink}
        show(id,label)
      }
    }
    const clear=()=>{
      if(label&&hints.get(id)===label)show(id)
      label=undefined
    }
    const unlink=()=>{
      if(disposed)return
      owned=false;allowed.current=false;serial++;clear()
      latestControl.current.toggle(false)
      quoteRef.current?.clear()
      if(holding)void revoke(base)
    }
    disconnect.current=unlink
    const suspend=()=>{
      serial++;connecting=false;lastPause=Date.now()
      if(!hidden&&!disposed&&owned&&label&&hints.get(id)===label){
        label={text:'PPT · 暂停中',unlink};show(id,label)
      }else clear()
      if(started&&owned)void send(id,{...base,suspend:true}).catch(()=>{})
    }
    const lost=()=>{
      owned=false;allowed.current=false;clear();status('other')
      latestControl.current.toggle(false)
    }
    function handle(data:{answer?:Suggestion;consumed?:string[];instance?:string}){
      if(data.instance&&instance!==data.instance){instance=data.instance;cursor=0}
      const keys=data.consumed
      if(keys?.length&&quoteRef.current?.references.some(ref=>ref.key&&keys.includes(ref.key)))quoteRef.current.consume(keys)
      if(data.answer && data.answer.cursor>cursor && data.answer.revision===revision){
        cursor=data.answer.cursor
        latest.current(data.answer)
      }
    }
    const sync=()=>{
      if(disposed||!owned||paused||hidden||!holding||!currentTarget)return
      const data=currentTarget,resume=explicit.current!==token
      started=true;connecting=true
      const current=++serial,selection:Selection=JSON.parse(data)
      revision=selection.revision
      const range=selection.scope==='all'?'整份项目 · '+selection.total+' 页':selection.scope==='selected'?
        '选定 '+selection.snapshots?.length+' 页':selection.section+' · 第 '+(selection.index+1)+' 页'
      const text='PPT · '+range+(selection.readOnly?' · 仅查看':selection.autoApply?'':' · 先确认')
      // Navigation changes the host target, but not a project/selection badge.
      const stable=label&&hints.get(id)===label&&label.text===text&&
        label.quotes?.references===quoteRef.current?.references
      if(!stable&&!failures){clear();status('linking')}
      void send(id,{...base,target:selection,cursor,resume},()=>{
        if(disposed||current!==serial)return false
        if(!resume)explicit.current=undefined
        return true
      }).then(resp=>{
        if(disposed||current!==serial)return
        if(resp?.linked!==true){if(resp?.reason==='other')lost();else failed();return}
        failures=retryAt=0
        allowed.current=true
        if(!stable){
          label={text,quotes:quoteRef.current,unlink}
          show(id,label)
          status('active')
        }
        handle(resp)
      }).catch(()=>{if(!disposed&&current===serial)failed()})
        .finally(()=>{if(current===serial)connecting=false})
    }
    push.current=(data,disabled)=>{
      currentTarget=data
      if(disabled&&!paused)suspend()
      paused=disabled
      sync()
    }
    const canPoll=()=>!disposed&&owned&&holding&&!paused&&!hidden&&!polling&&!connecting&&Date.now()>=retryAt
    const receive=async()=>{
      if(!canPoll())return
      if(!label||failures){sync();return}
      polling=true
      const current=serial
      await send(id,{...base,cursor},()=>!disposed&&serial===current).then(resp=>{
        if(disposed||serial!==current)return
        if(resp?.linked!==true){
          if(resp?.reason==='missing' && currentTarget){
            if(!instance)cursor=0
            sync()
          }else if(resp?.reason==='other')lost()
          else failed()
          return
        }
        if(label&&hints.get(id)!==label){show(id,label);status('active')}
        handle(resp)
      }).catch(()=>{if(!disposed&&serial===current)failed()}).finally(()=>{polling=false})
    }
    const notices=listenCommands(id,token,()=>running.current&&!!label&&canPoll(),receive)
    // Keep renewing the authorization lease even without pending work.
    let ticks=0
    const timer=setInterval(()=>{
      if(paused&&holding&&started&&owned&&!hidden&&Date.now()-lastPause>=15000){
        lastPause=Date.now()
        void send(id,{...base,suspend:true},()=>paused&&owned&&!disposed&&!hidden).catch(()=>{})
      }
      if(failures||(running.current&&!notices.listening())||++ticks%5===0)void receive()
    },450)
    function wake(){
      if(document.visibilityState==='hidden'||hidden||disposed||!owned)return
      retryAt=0
      void receive()
    }
    // Duplicating a tab clones sessionStorage. Only the original tab may
    // silently resume its token; a duplicate needs a fresh explicit click.
    let waiting:AbortController|undefined
    function relinquish(){
      waiting?.abort();waiting=undefined
      holding=!navigator.locks;release?.();release=undefined
    }
    function claim(){
      if(!navigator.locks){sync();return}
      // Allow a retiring renderer to release its lock. Never queue forever
      // behind a live tab or take over when it eventually closes.
      const request=waiting=new AbortController()
      const timer=setTimeout(()=>request.abort(),1500)
      void navigator.locks.request('ppt-link:'+token,{signal:request.signal},async lock=>{
        if(waiting!==request||disposed||hidden||!owned)return
        clearTimeout(timer)
        if(!lock){lost();return}
        holding=true;sync()
        await new Promise<void>(done=>{release=done})
      }).catch(()=>{if(waiting===request&&!disposed&&!hidden&&owned)lost()})
        .finally(()=>clearTimeout(timer))
    }
    function hide(){if(hidden)return;hidden=true;allowed.current=false;suspend();relinquish()}
    function restore(){if(hidden){hidden=false;claim()}}
    claim()
    window.addEventListener('pagehide',hide)
    window.addEventListener('pageshow',restore)
    window.addEventListener('online',wake)
    window.addEventListener('focus',wake)
    document.addEventListener('resume',wake)
    document.addEventListener('visibilitychange',wake)
    return ()=>{
      disposed=true
      if(!hidden)suspend()
      relinquish()
      allowed.current=false;push.current=undefined;disconnect.current=undefined
      notices.stop();clearInterval(timer);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',restore)
      window.removeEventListener('online',wake);window.removeEventListener('focus',wake);document.removeEventListener('visibilitychange',wake)
      document.removeEventListener('resume',wake)
    }
  },[id,token,activated])
  useLayoutEffect(()=>push.current?.(identity,disabled),[id,token,activated,disabled,identity])
  const linked=enabled&&activated&&!disabled&&state==='active'
  const hint=disabled?'关联暂停':state==='other'?'其他窗口已关联，点击切换到此处':!enabled?'按所选范围和方式关联当前对话':state==='failed'?'正在重连，点击解除关联':linked?'已关联，点击解除':'关联中'
  const linkState=!disabled&&(enabled||state==='other')?state:'idle'
  return {anchor,linked,enabled,allowed,linkState,button:id?<button className="draft-link-action" aria-pressed={linked}
    aria-label={enabled?'解除页面关联':'关联对话'}
    title={hint} aria-description={hint}
    onClick={()=>{
      if(enabled&&disconnect.current){disconnect.current();return}
      status('linking');control.toggle(!enabled)
    }} disabled={disabled&&!enabled}>
    {enabled?'解除关联':state==='other'?'切换到此处':'关联对话'}
  </button>:null}
}
