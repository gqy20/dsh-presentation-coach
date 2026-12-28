import {useLayoutEffect,useRef,useState} from 'react'
import type {Deck,Version} from './model'
import {changes} from './project-files'
import {compactDate} from '../workspace/display'
import {Icon} from './Tools'

export const clock=(seconds:number)=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
export function DurationInput({seconds,save}:{seconds:number;save:(n:number)=>void}){
  const [text,set]=useState(clock(seconds))
  const match=/^(\d{1,4})(?:[:：]([0-5]\d))?$/.exec(text.trim())
  const value=match?(match[2]?Number(match[1])*60+Number(match[2]):Number(match[1])):0
  const valid=value>0&&value<=3600
  return <label className="draft-duration" title="计划时长，输入秒数或分:秒">时长<input aria-label="计划时长" value={text} maxLength={6} onChange={e=>set(e.target.value)} aria-invalid={!valid}
    onFocus={e=>e.target.select()} onKeyDown={e=>{
      if(e.nativeEvent.isComposing)return
      if(e.key==='Escape'){e.stopPropagation();set(clock(seconds))}
      if(e.key==='Enter'){e.preventDefault();if(valid)e.currentTarget.blur()}
    }} onBlur={()=>{set(clock(valid?value:seconds));if(valid&&seconds!==value)save(value)}}/>
    {!valid&&<small role="alert">输入 1–3600 秒或 1:10</small>}</label>
}

export function OutlineResize(){
  const ref=useRef<HTMLDivElement>(null),start=useRef<number|undefined>(undefined)
  const key='coach.outline.width'
  function resize(value?:number,save=true){
    const grid=ref.current!.parentElement!.parentElement!
    if(value===undefined)grid.style.removeProperty('--outline-width')
    else grid.style.setProperty('--outline-width',Math.round(Math.max(130,Math.min(320,value,grid.clientWidth*.4)))+'px')
    if(save)try{if(value===undefined)localStorage.removeItem(key);else localStorage.setItem(key,String(ref.current!.parentElement!.offsetWidth))}catch{}
  }
  useLayoutEffect(()=>{
    const node=ref.current!,nav=node.parentElement!
    try{const width=Number(localStorage.getItem(key));if(width>=130&&width<=320)nav.parentElement!.style.setProperty('--outline-width',width+'px')}catch{}
    const observer=new ResizeObserver(()=>node.setAttribute('aria-valuenow',String(nav.offsetWidth)))
    observer.observe(nav);return ()=>observer.disconnect()
  },[])
  return <div ref={ref} role="separator" tabIndex={0} aria-orientation="vertical" aria-label="调整大纲宽度" aria-valuemin={130} aria-valuemax={320} title="拖动调整大纲宽度，双击复位" className="draft-outline-resize"
    onDoubleClick={()=>resize()} onPointerDown={e=>{if(e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);start.current=e.clientX-e.currentTarget.parentElement!.offsetWidth}}
    onPointerMove={e=>{if(start.current!==undefined)resize(e.clientX-start.current,false)}} onLostPointerCapture={()=>{if(start.current!==undefined)resize(ref.current!.parentElement!.offsetWidth);start.current=undefined}}
    onKeyDown={e=>{if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return;e.stopPropagation();e.preventDefault();resize(e.key==='Home'?undefined:e.currentTarget.parentElement!.offsetWidth+(e.key==='ArrowRight'?10:-10))}}/>
}

export function NotesResize(){
  const key='coach.preview.percent'
  const [width,setWidth]=useState(()=>{try{const n=Number(localStorage.getItem(key));if(n>=50&&n<=100)return n}catch{}return 100})
  const start=useRef<{y:number;width:number;max:number}|undefined>(undefined)
  const bar=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const stage=bar.current!.previousElementSibling as HTMLElement
    stage.style.width=width+'%'
    return ()=>{stage.style.removeProperty('width')}
  },[width])
  function resize(n:number,save=true){
    const value=Math.round(Math.max(50,Math.min(100,n)))
    setWidth(value)
    if(save)try{localStorage.setItem(key,String(value))}catch{}
  }
  return <div ref={bar} className="draft-notes-resize" role="separator" tabIndex={0} aria-label="调整讲稿高度" aria-orientation="horizontal"
    aria-valuemin={50} aria-valuemax={100} aria-valuenow={width} aria-valuetext={'预览宽度 '+width+'%'} title="向上拖动扩大讲稿，双击复位"
    onDoubleClick={()=>resize(100)} onPointerDown={e=>{
      if(e.button!==0)return
      e.currentTarget.setPointerCapture(e.pointerId)
      start.current={y:e.clientY,width:e.currentTarget.previousElementSibling!.clientWidth,max:e.currentTarget.clientWidth}
    }} onPointerMove={e=>{
      const from=start.current
      if(from)resize((from.width+(e.clientY-from.y)*16/9)*100/from.max,false)
    }} onLostPointerCapture={()=>{start.current=undefined;resize(width)}}
    onKeyDown={e=>{if(!['ArrowUp','ArrowDown','Home'].includes(e.key))return
      e.preventDefault();e.stopPropagation();resize(e.key==='Home'?100:width+(e.key==='ArrowUp'?-5:5))}}/>
}

function title(v:Version,previous?:Version){
  const reason=v.reason.replace(/^自动应用\s*·\s*/,'')
  if(!previous||!reason.startsWith('批量改稿'))return reason
  const fields=new Set(changes(previous.deck,v.deck).details.flatMap(line=>line.replace(/^第 \d+ 页：/,'').split('、')))
  return fields.size?'调整'+Array.from(fields).slice(0,3).join('、'):reason
}
export function VersionHistory({versions,draft,compare}:{versions:Version[];draft:Deck;compare:(v:Version,n:number)=>void}){
  const groups:number[][]=[]
  versions.forEach((v,i)=>{
    if(v.task&&v.task.base===versions[i-1]?.task?.base&&v.task.id===versions[i-1].task?.id)groups.at(-1)!.push(i)
    else groups.push([i])
  })
  function row(i:number){
    const v=versions[i],n=versions.length-i,diff=changes(v.deck,draft),same=!diff.details.length
    return <button className="draft-revision" key={v.id} disabled={same} title={v.reason+' · '+new Date(v.date).toLocaleString()+' · '+(same?'与当前稿一致':'对比当前稿')} onClick={()=>compare(v,n)}>
      <strong>V{n} · {title(v,versions[i+1])}</strong><small>{compactDate(v.date)}</small>
      <small>{same?'与当前稿一致':diff.summary}</small>{!same&&<span>对比 <Icon name="right" size={12}/></span>}
    </button>
  }
  return <div className="draft-revisions">{groups.map(([first,...rest])=><div key={versions[first].id}>{row(first)}{!!rest.length&&<details><summary>同一任务的 {rest.length} 个早期版本</summary>{rest.map(row)}</details>}</div>)}</div>
}
