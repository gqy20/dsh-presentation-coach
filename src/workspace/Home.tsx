import { useEffect, useRef, useState } from 'react'
import { Icon, Tool } from '../studio/Tools'
import { Preview } from '../studio/Preview'
import { getProject, projects } from '../studio/library'
import type { Deck } from '../studio/model'
import { read, remove } from './storage'
import {compactDate} from './display'
import { checkReport, pendingKey, sameDeck, unpackPending } from './formats'
import type { Report } from './storage'

// Records that a crash or forced close may have left behind: journaled edits
// whose commit never landed, and reports whose audio arrived after the last save.
export function Recovery({edit,review}:{edit:(project?:string)=>void;review:(id:string)=>void}){
  const [found,setFound]=useState<{projects:{id:string;name:string}[];reports:{id:string;title:string}[]}>({projects:[],reports:[]})
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    let alive=true
    void (async()=>{
      const orphans:{id:string;name:string}[]=[]
      for(const entry of await projects()){
        const pending=unpackPending(await read<unknown>(pendingKey(entry.id)))
        if(!pending)continue
        try{
          const saved=await getProject(entry.id)
          if(pending.base===saved.revision&&!sameDeck(pending.draft,saved.draft))
            orphans.push({id:entry.id,name:saved.draft.name})
          else await remove(pendingKey(entry.id))
        }catch{/* A corrupt project record is surfaced when opened, not silently deleted. */}
      }
      const stale:{id:string;title:string}[]=[]
      for(const entry of (await read<{id:string;title:string}[]>('reports'))??[]){
        try{
          const report=await read<Report>(entry.id)
          if(!report)continue
          checkReport(report)
          if(report.interrupted)stale.push(entry)
        }catch{/* Unreadable reports stay listed in history. */}
      }
      if(alive)setFound({projects:orphans,reports:stale})
    })().catch(()=>{})
    return ()=>{alive=false}
  },[])
  if(!found.projects.length&&!found.reports.length)return null
  const drop=async(id:string)=>{
    setBusy(true);setError('')
    try{
      await remove(pendingKey(id))
      setFound(prev=>({...prev,projects:prev.projects.filter(p=>p.id!==id)}))
    }catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(false)}
  }
  return <section className="coach-recovery" aria-label="恢复未保存内容">
    <h2>发现未保存内容</h2>
    {error&&<p role="alert">{error}</p>}
    {found.projects.map(item=><div key={item.id} role="status">
      <span>「{item.name}」有上次未写入的修改</span>
      <button disabled={busy} onClick={()=>edit(item.id)}>找回</button>
      <button disabled={busy} onClick={()=>void drop(item.id)}>丢弃</button>
    </div>)}
    {found.reports.map(item=><div key={item.id} role="status">
      <span>「{item.title}」的录音比记录更新，可能异常中断</span>
      <button disabled={busy} onClick={()=>review(item.id)}>打开回听</button>
    </div>)}
  </section>
}

export function Home({history,open,edit,review,loading,dragging}:{
  history:{id:string;title:string;date?:number}[];open:()=>void;edit:(project?:string)=>void
  review:(id:string)=>void;loading:boolean;dragging:boolean
}){
  const [recent,setRecent]=useState<{id:string;deck:Deck;date:number}[]>([])
  const [error,setError]=useState(false)
  useEffect(()=>{
    let alive=true
    void (async()=>{
      const list=(await projects()).sort((a,b)=>b.date-a.date).slice(0,3)
      const cards=[]
      for(const entry of list){
        if(!alive)return
        const {draft}=await getProject(entry.id)
        cards.push({id:entry.id,deck:{...draft,pages:draft.pages.map((p,i)=>i?{...p,picture:undefined}:p)},date:entry.date})
      }
      if(alive)setRecent(cards)
    })().catch(()=>{if(alive)setError(true)})
    return ()=>{alive=false}
  },[])
  return <section className="coach-home">
    <Recovery edit={edit} review={review}/>
    <header><h2>{recent.length?'最近项目':'开始汇报'}</h2>
      <div className="actions">
        <Tool icon="file" label="项目与导入" onClick={()=>edit()}/>
        <Tool icon="upload" label="导入课件" disabled={loading} onClick={open}/>
        <button className="home-new" disabled={loading} aria-label="制作 PPT" onClick={()=>edit('new')}><Icon name="add"/>新建汇报</button>
      </div>
    </header>
    {error&&<p role="alert">未能读取最近项目</p>}
    {recent.length&&!dragging?<div className="home-projects">
      {recent.map(({id,deck,date})=><button key={id} onClick={()=>edit(id)} disabled={loading}>
        <Preview deck={deck} index={0}/><strong>{deck.name}</strong>
        <small title={new Date(date).toLocaleString()}>{compactDate(date)}</small>
      </button>)}
    </div>:<button className="home-drop" aria-label="打开课件" onClick={open} disabled={loading}>
      <Icon name="play" size={36}/><strong>{dragging?'松开以打开':'拖入或选择课件'}</strong><small>PPT · PPTX · PDF</small>
    </button>}

    {!!history.length&&<>
      <h2>最近试讲</h2>
      <div className="home-reports">{history.slice(0,5).map(item=>{
        const cut=item.title.lastIndexOf(' · ')
        return <button key={item.id} disabled={loading} onClick={()=>review(item.id)}>
          <Icon name="clock"/><span>{cut>0?item.title.slice(0,cut):item.title}</span>
          <small title={item.title}>{item.date?compactDate(item.date):cut>0?item.title.slice(cut+3):''}</small><Icon name="right"/>
        </button>
      })}</div>
    </>}
  </section>
}

export function Timer({start}:{start:{current:number}}){
  const [elapsed,set]=useState(0)
  useEffect(()=>{
    const tick=()=>set(start.current?Math.floor((performance.now()-start.current)/1000):0)
    tick()
    const timer=setInterval(tick,500)
    return ()=>clearInterval(timer)
  },[start])
  return <time className="coach-time">{String(Math.floor(elapsed/60)).padStart(2,'0')}:{String(elapsed%60).padStart(2,'0')}</time>
}

// A single tooltip follows both pointer and keyboard focus, even inside a scrolling inspector.
export function Hints(){
  const anchor=useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    const root=anchor.current?.closest<HTMLElement>('[data-presentation-coach]')
    if(!root)return
    const doc=root.ownerDocument
    const tip=doc.createElement('div')
    tip.className='coach-tool-hint'
    tip.setAttribute('aria-hidden','true')
    let timer=0
    const hide=()=>{clearTimeout(timer);tip.remove()}
    const show=(e:Event)=>{
      hide()
      const button=(e.target as Element).closest<HTMLElement>('button[aria-label]')
      if(!button||(!button.dataset.tip&&button.innerText.trim())||button.matches(':disabled'))return
      const name=button.dataset.tip||button.getAttribute('aria-label')
      if(!name)return
      timer=window.setTimeout(()=>{
        if(!button.isConnected||button.matches(':disabled,[aria-expanded="true"]'))return
        const r=button.getBoundingClientRect()
        tip.textContent=name
        doc.body.append(tip)
        tip.style.left=Math.max(6,Math.min(doc.documentElement.clientWidth-tip.offsetWidth-6,r.left+(r.width-tip.offsetWidth)/2))+'px'
        tip.style.top=(r.top>46?r.top-tip.offsetHeight-6:r.bottom+6)+'px'
      },e.type==='focusin'?70:360)
    }
    root.addEventListener('mouseover',show)
    root.addEventListener('focusin',show)
    const events=['mouseout','focusout','pointerdown','click','keydown','scroll']
    for(const k of events)root.addEventListener(k,hide,true)
    return ()=>{
      hide();root.removeEventListener('mouseover',show);root.removeEventListener('focusin',show)
      for(const k of events)root.removeEventListener(k,hide,true)
    }
  },[])
  return <span ref={anchor} hidden/>
}
