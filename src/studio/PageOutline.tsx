import {useLayoutEffect,useRef,useState,type RefObject} from 'react'
import {feedback} from './rehearsal'
import type {Deck,Page} from './model'
import {mergeSection,moveSection,preserveSections,sectionRanges,updateSection} from './sections'
import type {Sheet} from './layout'
import {stamp,type Report} from '../workspace/storage'
import {Preview} from './Preview'
import {Icon} from './Tools'

type Props={
  visible:ReadonlySet<number>
  reorder?:(id:string,before?:string)=>void
  onCommit?:(pages:Page[],message:string)=>void
  deck:Deck;sections:string[];active:string;onSelect:(id:string)=>void
  results:{sheet?:Sheet;pending:boolean}[]
  report?:Report;projectId:string;outline:RefObject<HTMLDivElement|null>
}

const sectionType='application/x-coach-section'
function savedFolds(key:string):Set<string>{
  try{return new Set(JSON.parse(localStorage.getItem(key)??'[]'))}catch{return new Set()}
}

export function PageOutline({visible,reorder,onCommit,deck,sections,active,onSelect,results,report,projectId,outline}:Props){
  const ranges=sectionRanges(deck,sections)
  const key='coach.folds.'+projectId
  const [folded,setFolded]=useState(()=>savedFolds(key))
  const [editing,edit]=useState<string>()
  const dialog=useRef<HTMLDialogElement>(null)
  const selected=ranges.findIndex(r=>r.id===editing)
  const range=ranges[selected]
  const current=deck.pages.findIndex(p=>p.id===active)
  const activeRange=ranges.find(r=>r.start<=current&&current<r.end)
  function fold(id:string,close:boolean){
    const next=new Set(folded)
    if(close)next.add(id);else next.delete(id)
    setFolded(next)
    try{localStorage.setItem(key,JSON.stringify(ranges.filter(r=>next.has(r.id)).map(r=>r.id)))}catch{/* Private browsing */}
  }
  useLayoutEffect(()=>{
    if(activeRange&&folded.has(activeRange.id))fold(activeRange.id,false)
  },[active,activeRange?.id])
  useLayoutEffect(()=>{if(editing)dialog.current?.showModal()},[editing])
  function commit(pages:Page[],message:string){
    dialog.current?.close();edit(undefined)
    onCommit?.(pages,message+'，可撤销')
  }
  function move(from:number,to:number){
    if(!onCommit||!ranges[from]||!ranges[to]||from===to)return
    const id=ranges[from].id
    commit(moveSection(deck,from,to),'已移动整节')
    requestAnimationFrame(()=>{
      const button=outline.current?.querySelector<HTMLButtonElement>(`[data-section="${id}"] button`)
      button?.focus({preventScroll:true});button?.scrollIntoView({block:'nearest',inline:'nearest'})
    })
  }
  const [drop,setDrop]=useState<number>()
  return <div className="draft-pages" ref={outline} onDragEnd={()=>setDrop(undefined)}
    onDragOver={event=>{
      if(!onCommit||!event.dataTransfer.types.includes(sectionType))return
      const target=(event.target as HTMLElement).closest<HTMLElement>('[data-range]')
      if(target){event.preventDefault();setDrop(Number(target.dataset.range))}
    }} onDrop={event=>{
      const id=event.dataTransfer.getData(sectionType)
      if(!id||drop===undefined)return
      event.stopPropagation();event.preventDefault();move(ranges.findIndex(r=>r.id===id),drop);setDrop(undefined)
    }}>
    {ranges.flatMap(({id,start,end,name},index)=>{
      const collapsed=folded.has(id)
      const label=`${name}（${end-start} 页）`
      return [<div className="draft-section" key={'section:'+id} data-section={id} data-range={index}
        data-drop={drop===index||undefined} data-active={activeRange?.id===id||undefined}>
        <button draggable={!!onCommit} aria-expanded={!collapsed} aria-label={label} data-tip={label+' · Alt + ↑ / ↓ 移动整节'}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" onClick={()=>fold(id,!collapsed)}
          onDragStart={event=>{event.dataTransfer.setData(sectionType,id);event.dataTransfer.effectAllowed='move'}}
          onKeyDown={event=>{
            if(event.altKey&&['ArrowUp','ArrowDown'].includes(event.key))move(index,index+(event.key==='ArrowUp'?-1:1))
            else if(event.key==='ArrowLeft'||event.key==='ArrowRight')fold(id,event.key==='ArrowLeft')
            else return
            event.preventDefault();event.stopPropagation()
          }}><Icon name="right" size={14}/><strong>{name}</strong><em>{end-start} 页</em></button>
        <button aria-label={'管理分节 · '+name} data-tip="管理分节" aria-haspopup="dialog" disabled={!onCommit} onClick={()=>edit(id)}><Icon name="edit" size={14}/></button>
      </div>,...deck.pages.slice(start,end).map((page,j)=>{
      const i=start+j
      const {sheet,pending}=results[i]
      const state=!sheet?undefined:pending?'stale':sheet.errors.length?'error':undefined
      const speech=feedback(report,projectId,page.id).length
      const name='第 '+(i+1)+' 页 · '+(page.title||'未命名页')
      const description=[state==='stale'?'缩略图已过期，点击本页刷新':state==='error'?sheet?.errors.join('，'):'',
        speech?speech+' 条发言':''].filter(Boolean).join(' · ')
      return <button hidden={collapsed} data-range={index} draggable={!!reorder} onDragStart={event=>{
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
            {!collapsed&&sheet&&(visible.has(i)||page.id===active)?<Preview deck={deck} index={i} sheet={sheet}/>:<span className="draft-pending">{sections[i]}　{page.title||'未命名页'}</span>}
            {state&&<span className="draft-flag" aria-hidden="true"><Icon name={state==='stale'?'reflow':'warning'} size={14}/></span>}
          </span>
          <small>{stamp(page.seconds*1000)}{speech>0&&<Icon name="audio" size={14}/>}</small>
        </span>
      </button>
      })]
    })}
    {range&&onCommit&&<dialog ref={dialog} className="draft-section-dialog" aria-label="管理分节" onClose={()=>edit(undefined)}>
      <form onSubmit={event=>{
        event.preventDefault()
        const name=String(new FormData(event.currentTarget).get('name')).trim()
        commit(deck.pages.map((p,i)=>i===range.start?updateSection(p,{sectionName:name||null}):p),'已更新节名')
      }}>
        <label>节名<input name="name" autoFocus maxLength={64} placeholder={range.name} defaultValue={deck.pages[range.start].sectionName}/></label>
        <div><button type="button" disabled={!selected} onClick={()=>move(selected,selected-1)}><Icon name="up"/>上移</button>
          <button type="button" disabled={selected===ranges.length-1} onClick={()=>move(selected,selected+1)}><Icon name="lower"/>下移</button></div>
        {range===activeRange&&current>range.start&&<button type="button" onClick={()=>commit(deck.pages.map((p,i)=>i===current?
          updateSection(p,{section:null,sectionName:p.title.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,64)||'新节'}):p),'已新建分节')}>从第 {current+1} 页新建节</button>}
        {selected>0&&deck.pages[range.start].course?.kind!=='defense-section'&&<button type="button" onClick={()=>commit(mergeSection(deck,selected),'已合并分节')}>
          {deck.pages.slice(range.start,range.end).some(p=>p.section)?'合并到上一节并清除本节固定编号':'合并到上一节'}</button>}
        {deck.pages.some(p=>p.section)&&<button type="button" onClick={()=>commit(preserveSections(deck,deck.pages,true),'全稿已按节编号')}>清除全稿固定节号，按节重排</button>}
        <div><button type="button" onClick={()=>dialog.current?.close()}>取消</button><button type="submit">保存节名</button></div>
      </form>
    </dialog>}
  </div>
}
