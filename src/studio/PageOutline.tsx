import type {RefObject} from 'react'
import {feedback} from './rehearsal'
import type {Deck} from './model'
import type {Sheet} from './layout'
import {stamp,type Report} from '../workspace/storage'
import {Preview} from './Preview'
import {Icon} from './Tools'

type Props={
  visible:ReadonlySet<number>
  reorder?:(id:string,before?:string)=>void
  deck:Deck;sections:string[];active:string;onSelect:(id:string)=>void
  results:{sheet?:Sheet;pending:boolean}[]
  report?:Report;projectId:string;outline:RefObject<HTMLDivElement|null>
}

export function PageOutline({visible,reorder,deck,sections,active,onSelect,results,report,projectId,outline}:Props){
  return <div className="draft-pages" ref={outline}>
    {deck.pages.map((page,i)=>{
      const {sheet,pending}=results[i]
      const state=!sheet?undefined:pending?'stale':sheet.errors.length?'error':undefined
      const speech=feedback(report,projectId,page.id).length
      const name='第 '+(i+1)+' 页 · '+(page.title||'未命名页')
      const description=[state==='stale'?'缩略图已过期，点击本页刷新':state==='error'?sheet?.errors.join('，'):'',
        speech?speech+' 条发言':''].filter(Boolean).join(' · ')
      return <button draggable={!!reorder} onDragStart={event=>{
          event.dataTransfer.setData('application/x-coach-outline',page.id)
          event.dataTransfer.effectAllowed='move'
        }} onDragOver={event=>{
          if(!reorder||!event.dataTransfer.types.includes('application/x-coach-outline'))return
          event.preventDefault()
          const box=event.currentTarget.getBoundingClientRect()
          event.currentTarget.dataset.insert=event.clientY<box.top+box.height/2?'before':'after'
        }} onDragLeave={event=>{
          if(!event.currentTarget.contains(event.relatedTarget as Node|null))delete event.currentTarget.dataset.insert
        }} onDrop={event=>{
          const from=event.dataTransfer.getData('application/x-coach-outline')
          if(!reorder||!from)return
          event.stopPropagation();event.preventDefault()
          const before=event.currentTarget.dataset.insert==='after'?deck.pages[i+1]?.id:page.id
          delete event.currentTarget.dataset.insert
          if(from!==page.id&&from!==before)reorder(from,before)
        }} key={page.id} data-index={i} data-page-state={state}
        data-tip={description||name} aria-label={name} aria-description={description||undefined}
        aria-current={page.id===active?'page':undefined} onClick={()=>onSelect(page.id)}>
        <b>{i+1}</b>
        <span>
          <span className="draft-thumbnail">
            {sheet&&(visible.has(i)||page.id===active)?<Preview deck={deck} index={i} sheet={sheet}/>:<span className="draft-pending">{sections[i]}　{page.title||'未命名页'}</span>}
            {state&&<span className="draft-flag" aria-hidden="true"><Icon name={state==='stale'?'reflow':'warning'} size={14}/></span>}
          </span>
          <small>{stamp(page.seconds*1000)}{speech>0&&<Icon name="audio" size={14}/>}</small>
        </span>
      </button>
    })}
  </div>
}
