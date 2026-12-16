import { useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore } from 'react'
import type {Reference} from './elements'
import { Icon } from './Tools'
import { api } from '../workspace/transport'
import type { Editable,Selection,Suggestion } from './agent'
import type { Page } from './model'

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
export function textOf({title,layout,body,notes,seconds,latinFont,latinScale,codeFont,bulletShape,bulletGap,bulletSize,figureLabel,table,font,textSize,textColor,link,effect,paragraphGap}:Page):Editable{
  return {title,layout,body,notes,seconds,latinFont,latinScale,codeFont,bulletShape,bulletGap,bulletSize,figureLabel,table,font,textSize,textColor,link,effect,paragraphGap}
}

// Serialize both focus and clear, including across unmount/remount of a session tab.
const pending=new Map<string,Promise<unknown>>()
function send(id:string,payload:object){
  const start=()=>api('studio-focus',payload)
  const prior=pending.get(id)
  const task=prior?prior.then(start,start):start()
  pending.set(id,task)
  const done=()=>{if(pending.get(id)===task)pending.delete(id)}
  void task.then(done,done)
  return task
}
export function useConversation(session:Session|undefined, target:Selection,disabled:boolean,
  receive:(suggestion:Suggestion)=>void,quotes?:Quotes){
  const quoteRef=useRef(quotes)
  quoteRef.current=quotes
  const [enabled,setEnabled]=useState(true)
  const [activatedSession,activate]=useState<string>()
  const [state,status]=useState<'linking'|'active'|'failed'|'other'>('linking')
  const anchor=useRef<HTMLDivElement>(null)
  const id=session?.sessionId
  const activated=!!id&&activatedSession===id
  const latest=useRef(receive)
  latest.current=receive
  const revision=target.revision
  const identity=JSON.stringify(target)
  const push=useRef<((s:string)=>void)|undefined>(undefined)
  const running=useRef(false)
  useEffect(()=>{
    if(!id||!anchor.current||activated)return
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting))activate(id)
    })
    observer.observe(anchor.current)
    return ()=>observer.disconnect()
  },[id,activated])
  useEffect(()=>{
    if(!session)return
    return session.watch(next=>{running.current=next})
  },[session])
  useLayoutEffect(()=>{
    if(!id||!enabled||!activated||disabled)return
    const token=crypto.randomUUID()
    const base={sessionId:id,token}
    let disposed=false,serial=0,cursor=0,polling=false,owned=true
    let currentTarget=''
    let label:Hint|undefined
    const clear=(forget=true)=>{
      if(label&&hints.get(id)===label)show(id)
      if(forget)label=undefined
    }
    const stop=()=>{
      if(disposed)return
      disposed=true;clear()
      void send(id,{...base,clear:true}).catch(()=>{})
    }
    function handle(data:{answer?:Suggestion;consumed?:string[]}){
      const keys=data.consumed
      if(keys?.length&&quoteRef.current?.references.some(ref=>ref.key&&keys.includes(ref.key)))quoteRef.current.consume(keys)
      if(data.answer && data.answer.cursor>cursor && data.answer.revision===revision){
        cursor=data.answer.cursor
        latest.current(data.answer)
      }
    }
    const sync=(data:string,resume=false)=>{
      if(disposed||!owned)return
      currentTarget=data
      const current=++serial,selection:Selection=JSON.parse(data)
      const range=selection.scope==='all'?'整份项目 · '+selection.total+' 页':selection.scope==='selected'?
        '选定 '+selection.snapshots?.length+' 页':selection.section+' · 第 '+(selection.index+1)+' 页'
      const text='PPT · '+range
      // Navigation changes the host target, but not a project/selection badge.
      const stable=label&&hints.get(id)===label&&label.text===text&&
        label.quotes?.references===quoteRef.current?.references
      if(!stable){clear();status('linking')}
      void send(id,{...base,target:selection,cursor,resume}).then(resp=>{
        if(disposed||current!==serial)return
        if(!resp.linked){owned=false;clear();status('other');return}
        if(!stable){
          label={text,quotes:quoteRef.current,unlink:()=>{quoteRef.current?.clear();setEnabled(false)}}
          show(id,label)
          status('active')
        }
        handle(resp)
      }).catch(()=>{if(!disposed && current===serial){clear();status('failed')}})
    }
    push.current=sync
    let ticks=0
    const timer=setInterval(()=>{
      if(disposed||!owned||polling||(!running.current && ++ticks%5!==0))return
      polling=true
      const current=serial
      void send(id,{...base,cursor}).then(resp=>{
        if(disposed||serial!==current)return
        if(!resp.linked){
          clear()
          if(resp.reason==='missing' && currentTarget){
            // A restarted Host has a fresh result cursor. Never take over a different tab.
            cursor=0
            sync(currentTarget,true)
          }else {owned=false;status('other')}
          return
        }
        if(label&&hints.get(id)!==label){show(id,label);status('active')}
        handle(resp)
      }).catch(()=>{if(!disposed && serial===current){clear(false);status('failed')}}).finally(()=>{polling=false})
    },450)
    window.addEventListener('pagehide',stop)
    return ()=>{stop();push.current=undefined;clearInterval(timer);window.removeEventListener('pagehide',stop)}
  },[id,enabled,activated,disabled,revision])
  useLayoutEffect(()=>push.current?.(identity),[id,enabled,activated,disabled,revision,identity])
  const linked=enabled&&activated&&!disabled&&state==='active'
  const hint=disabled?'关联暂停':!enabled?'关联到对话':state==='other'?'其他窗口已关联，点击断开':state==='failed'?'关联失败，点击断开后重试':linked?'解除关联。范围内的文字、讲稿与来源可供会话模型读取。':'正在关联'
  return {anchor,linked,enabled,button:id?<button className="draft-binding" aria-pressed={linked}
    aria-label={linked?'解除页面关联':enabled?'切换页面关联':'关联对话'}
    data-tip={hint} aria-description={hint} data-link-state={enabled&&!disabled?state:'idle'}
    onClick={()=>{if(enabled)quoteRef.current?.clear();setEnabled(!enabled)}} disabled={disabled}>
    <Icon name={enabled&&!disabled&&state==='failed'?'warning':'link'} size={16}/>{!enabled&&'关联对话'}
  </button>:null}
}
