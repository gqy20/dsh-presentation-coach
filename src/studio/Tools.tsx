import { useEffect, useRef, useState, type ReactNode } from 'react'
import { IconSettingsOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {OutputFormat} from './actions'

const glyph = {
  cloud:'M6 19h12a4.5 4.5 0 0 0 .6-9A7 7 0 0 0 5 9.6 4.8 4.8 0 0 0 6 19Z',
  mail:'M3 5h18v14H3zM3 6l9 7 9-7',
  key:'M12 8a5 5 0 1 1 4 4L8 20H4v-4l8-8ZM17 7h.1',
  shown:'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hidden:'M3 3l18 18M3 10l-1 2q5 8 13 7M9 5q8-1 13 7l-2 3',
  expand:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
  shrink:'M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5',
  close:'M6 6l12 12M6 18 18 6',
  reset:'M4 4v6h6M4 10a8 8 0 1 1 1 7',
  warning:'M12 3L2 21h20L12 3ZM12 9v5m0 3v.5',
  reflow:'M20 9a8 8 0 1 0 0 6M20 3v6h-6M8 10h7M8 14h5',
  upload:'M12 16V3M6 9l6-6 6 6M4 15v5h16v-5',
  folderIn:'M3 20V5h7l2 2h9v13H3ZM8 14h8m-3-3 3 3-3 3',
  audio:'M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4',
  photo:'M3 4h18v16H3zM4 17l5-6 4 4 3-3 5 5M15 8h1',
  save:'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6',
  file:'M3 8V5a1 1 0 0 1 1-1h6l2 2h8a1 1 0 0 1 1 1v2M3 9h18l-1.4 10H4.4L3 9Z',
  left:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',
  undo:'M9 5 3 11l6 6M4 11h10a6 6 0 0 1 6 6v2',
  redo:'m15 5 6 6-6 6m5-6H10a6 6 0 0 0-6 6v2',
  add:'M12 5v14M5 12h14',
  up:'M12 20V4m-7 7 7-7 7 7', lower:'M12 4v16m-7-7 7 7 7-7',
  copy:'M8 8h12v13H8zM16 5V3H4v13h1',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  edit:'m4 16 11-11 4 4L8 20H4v-4ZM15 5l2-2a1.5 1.5 0 0 1 2 0l2 2a1.5 1.5 0 0 1 0 2l-2 2M13 20h7',
  export:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  play:'M3 4h18v13H3zM12 17v4m-4 0h8M10 8l4 2.5-4 2.5Z',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  link:'M9 15l6-6m-4-2 2-2a4.25 4.25 0 1 1 6 6l-2 2m-4 4-2 2a4.25 4.25 0 1 1-6-6l2-2',
  slide:'M3 4h18v16H3zM3 9h18M10 9v11',
  gallery:'M3 4h7v6H3zM14 4h7v6h-7zM3 14h7v6H3zM14 14h7v6h-7z',
  pages:'M3 4h5v6H3zM3 14h5v6H3zM12 5h9m-9 4h6m-6 6h9m-9 4h6',
  align:'M4 3v18M8 5h13v5H8zM8 14h9v5H8z',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  check:'m5 12 4 4L19 6',
  pin:'M8 3h8l1 5 3 3v2h-6v8l-2-2-2 2v-8H4v-2l3-3 1-5Z',
}
export function Icon({name,size=16}:{name:keyof typeof glyph;size?:number}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={glyph[name]}/></svg>
}

export function Tool({label,icon,disabled,onClick}:{label:string;icon:keyof typeof glyph;disabled?:boolean;onClick:()=>void}){
  const tip=icon==='gallery'?'全稿对照 · 浏览缩略图和讲述主线':icon==='align'?'统一排版 · 检查版式差异并预览修改':label
  return <button type="button" className={'draft-icon tool-'+icon} data-tip={tip} aria-label={label} disabled={disabled} onClick={onClick}>
    <Icon name={icon}/>
    {icon==='reflow'&&<span>{label}</span>}
  </button>
}

type MenuProps={disabled:boolean;children:ReactNode}
export function FileMenu({disabled,children,label='项目',showLabel=false}:{disabled:boolean;children:ReactNode;label?:string;showLabel?:boolean}){
  return <ToolbarMenu disabled={disabled} label={label} tip="切换项目" showLabel={showLabel}>{children}</ToolbarMenu>
}
export function SettingsButton({disabled,open,onClick}:{disabled:boolean;open:boolean;onClick:()=>void}){
  return <button className="draft-settings" type="button" aria-label="设置" data-tip="设置" aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={onClick}><IconSettingsOutlineRegular size={18}/></button>
}
const formatKey='presentation-coach.export-format'
function lastFormat():OutputFormat|undefined{
  try{
    const value=localStorage.getItem(formatKey)
    if(value==='pptx'||value==='pdf'||value==='both')return value
  }catch{/* Storage may be unavailable in embedded windows. */}
}
export function ExportMenu({disabled,onExport,inspect,batch,children}:MenuProps&{
  onExport:(format:OutputFormat)=>Promise<unknown>;inspect:(format:OutputFormat)=>void;batch:ReactNode
}){
  const [recent,remember]=useState(lastFormat)
  function request(format:OutputFormat){
    void onExport(format).then(()=>{
      remember(format)
      try{localStorage.setItem(formatKey,format)}catch{/* Keep the in-memory preference. */}
    },()=>{/* useStudioExport displays the error. */})
  }
  return <ToolbarMenu disabled={disabled} label="导出" tip="导出" exporting>
    {(['pptx','pdf','both'] as const).map(format=><button key={format} type="button" onClick={()=>request(format)}>
      {{pptx:'PowerPoint',pdf:'PDF',both:'同时导出两种格式'}[format]}
      <small>{recent===format?'上次使用':format==='both'?'':'.'+format}</small>
    </button>)}
    <div className="draft-pop-group"><button type="button" onClick={()=>inspect(recent??'pptx')}>导出前检查</button>{batch}</div>
    <div className="draft-pop-group">{children}</div>
  </ToolbarMenu>
}
export function ToolbarMenu({disabled,children,label,tip,exporting,importing,showLabel}:MenuProps&{label:string;tip:string;exporting?:boolean;importing?:'icon'|'text';showLabel?:boolean}){
  const [open,setOpen]=useState(false)
  const parent=useRef<HTMLDivElement>(null)
  const trigger=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    if(!open)return
    const outside=(e:Event)=>{
      if(parent.current&&!e.composedPath().includes(parent.current))setOpen(false)
    }
    const doc=parent.current!.ownerDocument
    doc.addEventListener('pointerdown',outside,true)
    doc.addEventListener('focusin',outside,true)
    return ()=>{
      doc.removeEventListener('pointerdown',outside,true)
      doc.removeEventListener('focusin',outside,true)
    }
  },[open])
  useEffect(()=>{if(disabled)setOpen(false)},[disabled])
  return <div className={importing?'draft-import-menu':exporting?'draft-export-menu':'draft-file'} ref={parent} onKeyDown={e=>{
    if((e.target as Element).closest('dialog'))return
    if(open&&e.key==='Escape'){e.stopPropagation();setOpen(false);trigger.current?.focus()}
    if(open&&(exporting||importing)&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
      e.preventDefault()
      const choices=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('.draft-pop button:not(dialog button):enabled')).filter(item=>item.getClientRects().length)
      const index=choices.indexOf(e.target as HTMLElement)
      const step=e.key==='ArrowDown'?1:-1
      choices[index<0?(step>0?0:choices.length-1):(index+step+choices.length)%choices.length]?.focus()
    }
  }}>
    <button type="button" ref={trigger} className={exporting?'draft-export':undefined} aria-label={label} data-tip={open?undefined:tip} aria-expanded={open}
      disabled={disabled} onClick={()=>setOpen(!open)}>
      <Icon name={importing?'upload':exporting?'export':'file'} size={18}/>{(importing==='text'||showLabel)&&label}
    </button>
    <div className="draft-pop" hidden={!open} role="group" aria-label={exporting?'导出格式':tip}
      onClick={e=>{if((e.target as Element).closest('button')){setOpen(false);trigger.current?.focus()}}}
      onChange={e=>{if((e.target as HTMLElement).tagName==='SELECT')setOpen(false)}}>
      {children}
    </div>
  </div>
}
