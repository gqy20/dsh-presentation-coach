import {useId,useLayoutEffect,useRef,useState} from 'react'
import type {useConversation} from './Conversation'
import {pageRange,type Scope} from './batch'
import type {Deck} from './model'
import {Icon} from './Tools'
import {restoreLink,storeLink,type Grant} from './link-state'

export type {Grant}
export type LinkControl={token?:string;explicit:{current?:string};toggle:(value:boolean)=>void}
export function useProjectLink(session:string|undefined,project:string,draft:Deck,pageId:string,select:(id:string)=>void){
  const key=JSON.stringify([session,project])
  const initial=()=>({key,...restoreLink(session,project,draft.pages.map(p=>p.id))})
  const [link,update]=useState(initial)
  if(link.key!==key)update(initial())
  const {grant,token}=link
  const explicit=useRef<string|undefined>(undefined)
  useLayoutEffect(()=>{
    if(token&&link.pageId&&grant.scope==='page')select(link.pageId)
  },[key])
  // Persist immediately on a click (before a reload) and when navigating.
  function persist(next:typeof link){
    if(session)storeLink(session,project,{...next,pageId})
    update(next)
  }
  useLayoutEffect(()=>{
    if(session&&link.key===key)storeLink(session,project,{grant,token,pageId})
  },[session,project,pageId,token,grant])
  function toggle(on:boolean){
    const token=on?crypto.randomUUID():undefined
    explicit.current=token
    persist({...link,token})
  }
  return {grant,setGrant:(grant:Grant)=>persist({...link,grant}),linkControl:{token,explicit,toggle}}
}
export function ScopePicker({binding,draft,grant,change,autoApply,onAuto}:{binding:ReturnType<typeof useConversation>;draft:Deck;grant:Grant;change:(value:Grant)=>void;autoApply?:string;onAuto?:(auto:boolean)=>void}){
  const panel=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),id=useId()
  const [open,setOpen]=useState(false)
  const [choosing,choose]=useState(false)
  const [value,setValue]=useState('')
  const [error,fail]=useState('')
  const selected=draft.pages.flatMap((page,index)=>grant.ids?.includes(page.id)?[index+1]:[])
  const range=grant.scope==='all'?'整稿':grant.scope==='page'?'当前页':`选定 ${selected.length} 页`
  const mode=grant.readOnly?'仅查看':autoApply?'直接保存':'先确认'
  const label=binding.linked?`${range} · ${mode}`:binding.linkState==='other'?'切换关联':binding.linkState==='failed'?'重连中':binding.enabled?binding.linkState==='idle'?'关联暂停':'关联中':'关联对话'
  useLayoutEffect(()=>{
    if(!open)return
    const el=panel.current!,button=trigger.current!
    const place=()=>{
      const rect=button.getBoundingClientRect()
      el.style.left=Math.max(8,Math.min(rect.right-el.offsetWidth,innerWidth-el.offsetWidth-8))+'px'
      el.style.top=Math.max(8,Math.min(rect.bottom+5,innerHeight-el.offsetHeight-8))+'px'
    }
    place()
    const observer=new ResizeObserver(place)
    observer.observe(el);observer.observe(button)
    window.addEventListener('resize',place);window.addEventListener('scroll',place,true)
    return ()=>{observer.disconnect();window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true)}
  },[open])
  function submit(){
    try{
      const ids=pageRange(value,draft.pages.length).map(number=>draft.pages[number-1].id)
      change({scope:'selected',ids,readOnly:grant.readOnly})
      choose(false)
    }catch(error){fail((error as Error).message)}
  }
  return <div className="draft-association">
    <button type="button" ref={trigger} className="draft-binding" data-link-state={binding.linkState} popoverTarget={id}
      aria-haspopup="dialog" aria-expanded={open} aria-label={binding.enabled?'对话关联设置 · '+label:'关联对话'}
      data-tip={open?undefined:binding.linked?'已关联 · '+label:'设置当前对话的访问范围和修改权限'}>
      {binding.linked?<><i aria-hidden="true"/>{range} · {mode==='直接保存'?'自动':mode}</>:<><Icon name={binding.linkState==='failed'?'warning':'link'} size={15}/>{label}</>}
    </button>
    <div className="draft-scope" ref={panel} id={id} popover="auto" role="dialog" aria-label="对话关联设置" onToggle={e=>{
      const visible=e.currentTarget.matches(':popover-open');setOpen(visible);if(!visible)choose(false)
    }}>
    <label>关联范围
    <select aria-label="关联范围" title="仅允许当前对话访问所选范围" value={grant.scope}
      onChange={event=>{
        const scope=event.target.value as Scope|'choose'
        if(scope==='selected'||scope==='choose'){
          setValue(selected.join(','));fail('');choose(true)
        }else{choose(false);change({scope,readOnly:grant.readOnly})}
      }}>
      <option value="page">当前页</option>
      <option value="selected">{grant.scope==='selected'?'已选 '+selected.length+' 页':'选定页面'}</option>
      {grant.scope==='selected'&&<option value="choose">调整页码…</option>}
      <option value="all">整稿</option>
    </select></label>
    <label>AI 修改方式
    <select aria-label="AI 修改方式" title={grant.readOnly?'仅查看，可分析和预览':autoApply?'直接保存修改，可撤销':'确认后保存修改'}
      value={grant.readOnly?'view':autoApply?'auto':'confirm'} onChange={e=>{
        const mode=e.target.value
        if(mode!=='view'&&onAuto)onAuto(mode==='auto')
        change({...grant,readOnly:mode==='view'})
      }}>
      <option value="view">仅查看</option>
      {(onAuto||!autoApply)&&<option value="confirm">先确认</option>}
      {(onAuto||autoApply)&&<option value="auto">直接保存</option>}
    </select></label>
    {choosing&&<div className="draft-range" role="group" aria-label="选择页码">
      <input autoFocus aria-label="授权页码" placeholder="例如 1,3,5-12" value={value}
        onChange={event=>setValue(event.target.value)} onKeyDown={event=>{
          if(event.key==='Enter')submit()
          if(event.key==='Escape'){event.preventDefault();event.stopPropagation();choose(false)}
        }}/>
      <button onClick={submit}>确定</button>
      <button onClick={()=>choose(false)}>取消</button>
      {error&&<small role="alert">{error}</small>}
    </div>}
    {!choosing&&<div className="draft-link-actions" onClick={e=>{if((e.target as Element).closest('button'))panel.current?.hidePopover()}}>
      {binding.button}<button type="button">{binding.enabled?'完成':'关闭'}</button>
    </div>}
    </div>
  </div>
}
