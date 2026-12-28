import {useLayoutEffect,useRef,useState,type RefObject,type MouseEvent,type KeyboardEvent,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {feedback} from './rehearsal'
import {blank,changePage,maxPages,type Deck,type Page} from './model'
import {batchPages} from './editor-ops'
import {mergeSection,moveSection,preserveSections,sectionRanges,updateSection} from './sections'
import type {Sheet} from './layout'
import {stamp,type Report} from '../workspace/storage'
import {Preview} from './Preview'
import {Icon} from './Tools'

type Props={
  visible:ReadonlySet<number>
  reorder?:(id:string,before?:string)=>void
  onCommit?:(pages:Page[],message:string,followId?:string)=>void
  deck:Deck;sections:string[];active:string;onSelect:(id:string)=>void
  results:{sheet?:Sheet;pending:boolean}[]
  report?:Report;projectId:string;outline:RefObject<HTMLDivElement|null>
}

const sectionType='application/x-coach-section'
const views={preview:'缩略图',compact:'紧凑',titles:'仅标题'}
type View=keyof typeof views
const viewKey='coach.outline.view'
function savedView():View{
  try{const value=localStorage.getItem(viewKey);if(value==='compact'||value==='titles')return value}catch{/* Private browsing */}
  return 'preview'
}
function More(){
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">{[4,12,20].map(x=><circle key={x} cx={x} cy="12" r="2"/>)}</svg>
}
type Target={kind:'section'|'page'|'outline';index:number;trigger:HTMLElement;x:number;y:number;deck:Deck}
function OutlineMenu({target,close,children}:{target:Target;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const panel=ref.current!
    panel.showPopover()
    panel.style.left=Math.max(6,Math.min(target.x,innerWidth-panel.offsetWidth-6))+'px'
    panel.style.top=Math.max(6,Math.min(target.y,innerHeight-panel.offsetHeight-6))+'px'
    panel.querySelector<HTMLElement>('button:enabled')?.focus({preventScroll:true})
    const dismiss=()=>{if(!panel.matches(':popover-open'))close()}
    panel.addEventListener('toggle',dismiss)
    return ()=>panel.removeEventListener('toggle',dismiss)
  },[target])
  return <div ref={ref} popover="auto" className="draft-outline-menu" role="group" aria-label={target.kind==='section'?'分节操作':target.kind==='page'?'幻灯片操作':'大纲选项'}
    onKeyDown={event=>{
      event.stopPropagation()
      if(event.key==='Escape'){event.preventDefault();close();target.trigger.focus();return}
      if(event.target instanceof HTMLSelectElement||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))return
      event.preventDefault()
      const controls=[...event.currentTarget.querySelectorAll<HTMLElement>('button:enabled,select')]
      const step=event.key==='ArrowUp'||event.key==='ArrowLeft'?-1:1
      controls[(controls.indexOf(event.target as HTMLElement)+step+controls.length)%controls.length]?.focus()
    }}>{children}</div>
}
function savedFolds(key:string):Set<string>{
  try{return new Set(JSON.parse(localStorage.getItem(key)??'[]'))}catch{return new Set()}
}

export function PageOutline({visible,reorder,onCommit,deck,sections,active,onSelect,results,report,projectId,outline}:Props){
  const ranges=sectionRanges(deck,sections)
  const key='coach.folds.'+projectId
  const [folded,setFolded]=useState(()=>savedFolds(key))
  const [editing,edit]=useState<string>()
  const [slot,setSlot]=useState<HTMLElement|null>(null)
  const [view,setView]=useState(savedView)
  const [menu,show]=useState<Target>()
  const [confirm,setConfirm]=useState(false)
  const selected=menu?.index??-1
  const range=ranges[selected]
  const targetPage=deck.pages[selected]
  const current=deck.pages.findIndex(p=>p.id===active)
  const activeRange=ranges.find(r=>r.start<=current&&current<r.end)
  function saveFolds(next:Set<string>){
    setFolded(next)
    try{localStorage.setItem(key,JSON.stringify(ranges.filter(r=>next.has(r.id)).map(r=>r.id)))}catch{/* Private browsing */}
  }
  function fold(id:string,close:boolean){
    const next=new Set(folded)
    if(close)next.add(id);else next.delete(id)
    saveFolds(next)
  }
  useLayoutEffect(()=>setSlot(outline.current?.closest('.draft-nav')?.querySelector<HTMLElement>('.draft-outline-options')??null),[outline])
  useLayoutEffect(()=>{
    if(activeRange&&folded.has(activeRange.id))fold(activeRange.id,false)
  },[active,activeRange?.id])
  useLayoutEffect(()=>{show(undefined);edit(undefined)},[deck,!!onCommit])
  function open(event:MouseEvent<HTMLElement>|KeyboardEvent<HTMLElement>,kind:Target['kind'],index=-1){
    if(kind!=='outline'&&!onCommit)return
    event.preventDefault();event.stopPropagation()
    const trigger=event.currentTarget,rect=trigger.getBoundingClientRect()
    const pointer='clientX' in event&&event.type==='contextmenu'&&!!(event.clientX||event.clientY)
    setConfirm(false)
    show({kind,index,trigger,x:pointer?event.clientX:rect.left,y:pointer?event.clientY:rect.bottom,deck})
  }
  function close(){show(undefined);menu?.trigger.focus({preventScroll:true})}
  function commit(pages:Page[],message:string,followId?:string){
    close();edit(undefined)
    onCommit?.(pages,message+'，可撤销',followId)
  }
  function move(from:number,to:number){
    if(!onCommit||!ranges[from]||!ranges[to]||from===to)return
    const id=ranges[from].id
    commit(moveSection(deck,from,to),'已移动整节')
    requestAnimationFrame(()=>{
      const button=outline.current?.querySelector<HTMLButtonElement>(`[data-section="${CSS.escape(id)}"] button`)
      button?.focus({preventScroll:true});button?.scrollIntoView({block:'nearest',inline:'nearest'})
    })
  }
  function split(i:number){
    commit(deck.pages.map((p,n)=>n===i?updateSection(p,{section:null,sectionName:p.title.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,64)||'新节'}):p),'已新建分节')
  }
  function pageAction(action:'copy'|'delete'|'hide'|'show',label:string){
    const next=batchPages(deck,[targetPage.id],action)
    commit(next.pages,label,action==='copy'||active===targetPage.id?next.active:active)
  }
  function moveToSection(index:number){
    const destination=ranges[index]
    if(!destination||selected>=destination.start&&selected<destination.end)return
    const remaining=preserveSections(deck,deck.pages.filter(p=>p!==targetPage))
    const moved=updateSection(targetPage,{section:null,sectionName:null})
    delete moved.chapter
    remaining.splice(destination.end-(selected<destination.start?1:0),0,moved)
    commit(remaining,'已移到「'+destination.name+'」',moved.id)
  }
  const canRemove=targetPage?.hidden||deck.pages.some(p=>!p.hidden&&p!==targetPage)
  const foldActions=<><button disabled={ranges.every(r=>folded.has(r.id))} onClick={()=>{saveFolds(new Set(ranges.map(r=>r.id)));close()}}>折叠全部</button>
    <button disabled={!folded.size} onClick={()=>{saveFolds(new Set());close()}}>展开全部</button></>
  const [drop,setDrop]=useState<number>()
  return <>{slot&&createPortal(<button type="button" aria-label="大纲选项" data-tip="大纲选项" aria-expanded={menu?.kind==='outline'} onClick={e=>open(e,'outline')}><More/></button>,slot)}
  <div className="draft-pages" data-view={view} ref={outline} onDragEnd={()=>setDrop(undefined)}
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
        {editing===id&&onCommit?<input autoFocus aria-label="节名" maxLength={64} defaultValue={deck.pages[start].sectionName??name}
          onFocus={e=>e.currentTarget.select()} onBlur={e=>{
            const value=e.currentTarget.value.replace(/[\x00-\x1f\x7f]/g,' ').trim()
            edit(undefined)
            if(value!==name&&(value||deck.pages[start].sectionName))commit(deck.pages.map((p,i)=>i===start?updateSection(p,{sectionName:value||null}):p),'已更新节名')
          }} onKeyDown={e=>{
            e.stopPropagation()
            if(e.nativeEvent.isComposing||!['Enter','Escape'].includes(e.key))return
            e.preventDefault()
            const row=e.currentTarget.parentElement
            if(e.key==='Escape')e.currentTarget.value=name
            e.currentTarget.blur()
            requestAnimationFrame(()=>row?.querySelector('button')?.focus())
          }}/>:<><button draggable={!!onCommit} aria-expanded={!collapsed} aria-label={label} data-tip={label+' · 双击改名 · Alt + ↑ / ↓ 移动整节'}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown F2 Shift+F10" onClick={()=>fold(id,!collapsed)}
          onDoubleClick={()=>{if(onCommit)edit(id)}} onContextMenu={e=>open(e,'section',index)}
          onDragStart={event=>{event.dataTransfer.setData(sectionType,id);event.dataTransfer.effectAllowed='move'}}
          onKeyDown={event=>{
            if(event.key==='F2'&&onCommit)edit(id)
            else if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')open(event,'section',index)
            else if(event.altKey&&['ArrowUp','ArrowDown'].includes(event.key))move(index,index+(event.key==='ArrowUp'?-1:1))
            else if(event.key==='ArrowLeft'||event.key==='ArrowRight')fold(id,event.key==='ArrowLeft')
            else return
            event.preventDefault();event.stopPropagation()
          }}><Icon name="right" size={14}/><strong>{name}</strong><em>{end-start}</em></button>
        <button aria-label={'管理分节 · '+name} data-tip="管理分节" aria-expanded={menu?.kind==='section'&&selected===index} disabled={!onCommit} onClick={e=>open(e,'section',index)}><More/></button></>}
      </div>,...deck.pages.slice(start,end).map((page,j)=>{
      const i=start+j
      const {sheet,pending}=results[i]
      const state=!sheet?undefined:pending?'stale':sheet.errors.length?'error':undefined
      const speech=feedback(report,projectId,page.id).length
      const name='第 '+(i+1)+' 页 · '+(page.title||'未命名页')
      const description=[state==='stale'?'缩略图已过期，点击本页刷新':state==='error'?sheet?.errors.join('，'):'',
        speech?speech+' 条发言':'',page.hidden?'已隐藏':'',view!=='preview'?stamp(page.seconds*1000):''].filter(Boolean).join(' · ')
      return <button hidden={collapsed} data-range={index} aria-keyshortcuts="Shift+F10" onContextMenu={e=>open(e,'page',i)}
        onKeyDown={e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')open(e,'page',i)}} draggable={!!reorder} onDragStart={event=>{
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
        data-tip={[name,description].filter(Boolean).join(' · ')} aria-label={name} aria-description={description||undefined}
        aria-current={page.id===active?'page':undefined} onClick={()=>onSelect(page.id)}>
        <b>{i+1}{page.hidden&&<Icon name="hidden" size={13}/>}</b>
        <span>
          <span className="draft-thumbnail">
            {view==='titles'?<span className="draft-outline-title">{page.title||'未命名页'}</span>:!collapsed&&sheet&&(visible.has(i)||page.id===active)?<Preview deck={deck} index={i} sheet={sheet}/>:<span className="draft-pending">{sections[i]}　{page.title||'未命名页'}</span>}
            {state&&<span className="draft-flag" aria-hidden="true"><Icon name={state==='stale'?'reflow':'warning'} size={14}/></span>}
          </span>
          {view==='preview'&&<small>{stamp(page.seconds*1000)}{speech>0&&<Icon name="audio" size={14}/>}</small>}
        </span>
      </button>
      })]
    })}
  </div>
  {menu&&menu.deck===deck&&<OutlineMenu target={menu} close={()=>show(undefined)}>
    {menu.kind==='outline'?<>
      {(Object.keys(views) as View[]).map(mode=><button key={mode} aria-pressed={mode===view} onClick={()=>{
        setView(mode);close();try{localStorage.setItem(viewKey,mode)}catch{/* Private browsing */}
      }}>{views[mode]}{mode===view&&<Icon name="check"/>}</button>)}
      <hr/>{foldActions}<hr/>
      <button disabled={!onCommit||!deck.pages.some(p=>p.section)} onClick={()=>confirm?commit(preserveSections(deck,deck.pages,true),'全稿已按节编号'):setConfirm(true)}>{confirm?'清除固定节号并重编全稿':'全稿重新编号'}</button>
    </>:menu.kind==='section'&&range?<>
      <div><button onClick={()=>{close();edit(range.id)}}><Icon name="edit"/>重命名</button>
        <button aria-label="上移整节" data-tip="上移整节 · Alt + ↑" disabled={!selected} onClick={()=>move(selected,selected-1)}><Icon name="up"/></button>
        <button aria-label="下移整节" data-tip="下移整节 · Alt + ↓" disabled={selected===ranges.length-1} onClick={()=>move(selected,selected+1)}><Icon name="lower"/></button></div>
      {range===activeRange&&current>range.start&&<button onClick={()=>split(current)}>从第 {current+1} 页新建节</button>}
      {selected>0&&deck.pages[range.start].course?.kind!=='defense-section'&&<button onClick={()=>commit(mergeSection(deck,selected),'已合并分节')}>
        {deck.pages.slice(range.start,range.end).some(p=>p.section)?'合并到上一节并清除本节固定编号':'合并到上一节'}</button>}
      <hr/>{foldActions}
    </>:targetPage&&<>
      <button disabled={deck.pages.length>=maxPages} onClick={()=>{const next=blank();commit(changePage(deck,targetPage,[targetPage,next]).pages,'已加页',next.id)}}><Icon name="add"/>在此页后加页</button>
      <button disabled={deck.pages.length>=maxPages} onClick={()=>pageAction('copy','已复制页面')}><Icon name="copy"/>复制此页</button>
      <button disabled={!canRemove} onClick={()=>targetPage.hidden?pageAction('show','已取消隐藏'):pageAction('hide','已隐藏页面')}><Icon name={targetPage.hidden?'shown':'hidden'}/>{targetPage.hidden?'取消隐藏':'隐藏此页'}</button>
      {!ranges.some(r=>r.start===selected)&&<button onClick={()=>split(selected)}>从第 {selected+1} 页新建节</button>}
      {ranges.length>1&&targetPage.course?.kind!=='defense-section'&&<select aria-label="移动到分节" defaultValue="" onChange={e=>moveToSection(Number(e.currentTarget.value))}>
        <option disabled value="">{targetPage.section?'移动到分节并自动编号':'移动到分节'}</option>
        {ranges.map((r,index)=>selected>=r.start&&selected<r.end?null:<option key={r.id} value={index}>{r.name} · 第 {r.start+1} 页起</option>)}
      </select>}
      <hr/><button className="draft-delete-page" disabled={!canRemove} onClick={()=>confirm?pageAction('delete','已删除页面'):setConfirm(true)}><Icon name="trash"/>{confirm?`确认删除第 ${selected+1} 页`:'删除此页'}</button>
    </>}
  </OutlineMenu>}</>
}
