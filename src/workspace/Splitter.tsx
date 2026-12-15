import {useLayoutEffect,useRef} from 'react'

export function Splitter({area,label}:{area:'editor'|'presenter'|'review';label:string}){
  const horizontal=area==='editor'
  const handle=useRef<HTMLDivElement>(null)
  const drag=useRef<{offset:number;id:number}|undefined>(undefined)
  const key='ppt-split:'+area
  function measure(){
    const node=handle.current!,parent=node.parentElement!
    const box=parent.getBoundingClientRect(),bar=node.getBoundingClientRect()
    const size=horizontal?parent.clientHeight:parent.clientWidth
    const start=horizontal?box.top:box.left
    const position=(horizontal?bar.top:bar.left)-start
    return {node,parent,size,start,position}
  }
  function save(){
    const value=handle.current?.parentElement?.style.getPropertyValue('--split')
    try{if(value)localStorage.setItem(key,value);else localStorage.removeItem(key)}catch{}
  }
  function move(position:number){
    const {parent,size}=measure(),limit=horizontal?180:300
    if(size)parent.style.setProperty('--split',100*Math.max(limit,Math.min(size-limit,position))/size+'%')
  }
  useLayoutEffect(()=>{
    const {node,parent}=measure()
    try{
      const stored=parseFloat(localStorage.getItem(key)??'')
      if(stored>0&&stored<100)parent.style.setProperty('--split',stored+'%')
    }catch{}
    const observer=new ResizeObserver(()=>{
      const {size,position}=measure()
      if(size)node.setAttribute('aria-valuenow',String(Math.round(position/size*100)))
    })
    observer.observe(parent)
    const preview=parent.querySelector('.draft-main,.stage,.review-slide')
    if(preview)observer.observe(preview)
    return ()=>{observer.disconnect();parent.style.removeProperty('--split')}
  },[key])
  const reset=()=>{measure().parent.style.removeProperty('--split');save()}
  return <div ref={handle} role="separator" tabIndex={0} className="coach-splitter"
    aria-label={label} aria-orientation={horizontal?'horizontal':'vertical'}
    title={label+' · 拖动或方向键调整，双击恢复默认'} onDoubleClick={reset}
    onPointerDown={event=>{
      if(event.button!==0||!event.isPrimary)return
      const {node,position,start}=measure()
      node.setPointerCapture(event.pointerId)
      drag.current={id:event.pointerId,offset:(horizontal?event.clientY:event.clientX)-start-position}
    }}
    onPointerMove={event=>{
      if(drag.current?.id===event.pointerId)move((horizontal?event.clientY:event.clientX)-measure().start-drag.current.offset)
    }}
    onLostPointerCapture={()=>{drag.current=undefined;save()}}
    onKeyDown={event=>{
      event.stopPropagation()
      const keys=horizontal?['ArrowUp','ArrowDown']:['ArrowLeft','ArrowRight']
      if(event.key==='Enter'){event.preventDefault();reset();return}
      if(!keys.includes(event.key))return
      event.preventDefault()
      move(measure().position+(event.key===keys[0]?-16:16));save()
    }}/>
}
