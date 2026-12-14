import { useEffect, useRef, useState } from 'react'
import { Icon, Tool } from '../studio/Tools'
import { Preview } from '../studio/Preview'
import { getProject, projects } from '../studio/library'
import type { Deck } from '../studio/model'

export function Home({history,open,edit,review,loading,dragging}:{
  history:{id:string;title:string}[];open:()=>void;edit:(project?:string)=>void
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
        <small>{new Date(date).toLocaleDateString()}</small>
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
          <small>{cut>0?item.title.slice(cut+3):''}</small><Icon name="right"/>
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
        if(!button.isConnected)return
        const r=button.getBoundingClientRect()
        tip.textContent=name
        doc.body.append(tip)
        tip.style.left=Math.max(6,Math.min(doc.documentElement.clientWidth-tip.offsetWidth-6,r.left+(r.width-tip.offsetWidth)/2))+'px'
        tip.style.top=(r.top>46?r.top-tip.offsetHeight-6:r.bottom+6)+'px'
      },e.type==='focusin'?70:360)
    }
    root.addEventListener('mouseover',show)
    root.addEventListener('focusin',show)
    const events=['mouseout','focusout','pointerdown','keydown','scroll']
    for(const k of events)root.addEventListener(k,hide,true)
    return ()=>{
      hide();root.removeEventListener('mouseover',show);root.removeEventListener('focusin',show)
      for(const k of events)root.removeEventListener(k,hide,true)
    }
  },[])
  return <span ref={anchor} hidden/>
}
