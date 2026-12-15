import { useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore } from 'react'
import type {Reference} from './elements'
import { Icon } from './Tools'
import { api } from '../workspace/transport'
import type { Editable,Selection,Suggestion } from './agent'
import type { Page } from './model'

export type Session={sessionId:string;publish:(key:string,status:'running'|'attention',text:string)=>()=>void;watch:(listener:(running:boolean)=>void)=>(()=>void)|undefined}
export type Quotes={consume:(keys:string[])=>void;references:Reference[];locate:(ref:Reference)=>void;remove:(ref:Reference)=>void;clear:()=>void}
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
  if(!hint)return null
  return <span style={{display:'flex',alignItems:'center',gap:4,maxWidth:'100%',overflowX:'auto'}}>
    {hint.quotes?.references.map((ref,index)=><span key={index} style={{display:'inline-flex',whiteSpace:'nowrap',background:'#e6f3ec',borderRadius:10}}>
      <button style={{border:0,color:'#185840',background:'none',cursor:'pointer'}} onClick={()=>hint.quotes?.locate(ref)}>第{ref.number}页 · {ref.label}</button>
      <button aria-label={'移除引用 '+(index+1)} style={{border:0,color:'#185840',background:'none',cursor:'pointer'}} onClick={()=>hint.quotes?.remove(ref)}>×</button>
    </span>)}
    <button type="button" aria-label={'解除关联 · '+hint.text} title="取消当前 PPT 关联，保留已输入的文字"
    onClick={hint.unlink} style={{display:'inline-flex',background:'#e6f3ec',color:'#185840',fontSize:12,
      border:0,borderRadius:999,padding:'4px 8px',whiteSpace:'nowrap',cursor:'pointer'}}>{hint.text}　×</button></span>
}
export function textOf({title,layout,body,notes,seconds,font,textSize,textColor,link,effect,paragraphGap}:Page):Editable{
  return {title,layout,body,notes,seconds,font,textSize,textColor,link,effect,paragraphGap}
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
  const [visible,visibleNow]=useState(false)
  const [state,status]=useState<'linking'|'active'|'failed'|'other'>('linking')
  const anchor=useRef<HTMLDivElement>(null)
  const id=session?.sessionId
  const latest=useRef(receive)
  latest.current=receive
  const revision=target.revision
  const identity=JSON.stringify(target)
  const push=useRef<((s:string)=>void)|undefined>(undefined)
  const running=useRef(false)
  useEffect(()=>{
    if(!id||!anchor.current)return
    const observer=new IntersectionObserver(([entry])=>visibleNow(entry.isIntersecting))
    observer.observe(anchor.current)
    return ()=>observer.disconnect()
  },[id])
  useEffect(()=>{
    if(!session)return
    return session.watch(next=>{running.current=next})
  },[session])
  useLayoutEffect(()=>{
    if(!id||!enabled||!visible||disabled)return
    const token=crypto.randomUUID()
    const base={sessionId:id,token}
    let disposed=false,serial=0,cursor=0,polling=false,owned=true
    let currentTarget=''
    let label:Hint|undefined
    const clear=()=>{if(hints.get(id)===label)show(id)}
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
      clear();status('linking')
      void send(id,{...base,target:selection,cursor,resume}).then(resp=>{
        if(disposed||current!==serial)return
        if(!resp.linked){owned=false;clear();status('other');return}
        const range=selection.scope==='all'?'整份项目 · '+selection.total+' 页':selection.scope==='selected'?
          '选定 '+selection.snapshots?.length+' 页':selection.section+' · 第 '+(selection.index+1)+' 页'
        label={text:'PPT · '+range,quotes:quoteRef.current,unlink:()=>{quoteRef.current?.clear();setEnabled(false)}}
        show(id,label);status('active');handle(resp)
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
      }).catch(()=>{if(!disposed && serial===current){clear();status('failed')}}).finally(()=>{polling=false})
    },450)
    window.addEventListener('pagehide',stop)
    return ()=>{stop();push.current=undefined;clearInterval(timer);window.removeEventListener('pagehide',stop)}
  },[id,enabled,visible,disabled,revision])
  useLayoutEffect(()=>push.current?.(identity),[id,enabled,visible,disabled,revision,identity])
  const linked=enabled&&visible&&!disabled&&state==='active'
  const hint=disabled?'关联暂停':!enabled?'关联到对话':state==='other'?'其他窗口已关联，点击断开':state==='failed'?'关联失败，点击断开后重试':linked?'解除关联。范围内的文字、讲稿与来源可供会话模型读取。':'正在关联'
  return {anchor,linked,button:id?<button className="draft-binding" aria-pressed={linked}
    aria-label={linked?'解除页面关联':enabled?'切换页面关联':'关联到对话'}
    data-tip={hint} aria-description={hint} data-link-state={enabled&&!disabled?state:'idle'}
    onClick={()=>{if(enabled)quoteRef.current?.clear();setEnabled(!enabled)}} disabled={disabled}>
    <Icon name={enabled&&!disabled&&state==='failed'?'warning':'link'} size={16}/>
  </button>:null}
}
