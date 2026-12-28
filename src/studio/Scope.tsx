import {useLayoutEffect,useRef,useState} from 'react'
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
export function ScopePicker({draft,grant,change,autoApply,onAuto}:{draft:Deck;grant:Grant;change:(value:Grant)=>void;autoApply?:string;onAuto?:(auto:boolean)=>void}){
  const [choosing,choose]=useState(false)
  const [value,setValue]=useState('')
  const [error,fail]=useState('')
  const selected=draft.pages.flatMap((page,index)=>grant.ids?.includes(page.id)?[index+1]:[])
  function submit(){
    try{
      const ids=pageRange(value,draft.pages.length).map(number=>draft.pages[number-1].id)
      change({scope:'selected',ids,readOnly:grant.readOnly})
      choose(false)
    }catch(error){fail((error as Error).message)}
  }
  return <div className="draft-scope">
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
      <option value="all">整份项目</option>
    </select>
    <span className="draft-mode" data-auto={!!autoApply&&!grant.readOnly}>
    <Icon name="edit"/>
    <select aria-label="AI 修改方式" title={grant.readOnly?'仅查看，可分析和预览':autoApply?'直接保存修改，可撤销':'确认后保存修改'}
      value={grant.readOnly?'view':autoApply?'auto':'confirm'} onChange={e=>{
        const mode=e.target.value
        if(mode!=='view'&&onAuto)onAuto(mode==='auto')
        change({...grant,readOnly:mode==='view'})
      }}>
      <option value="view">仅查看</option>
      {(onAuto||!autoApply)&&<option value="confirm">先确认</option>}
      {(onAuto||autoApply)&&<option value="auto">直接保存</option>}
    </select>
    </span>
    {choosing&&<div className="draft-range" role="group" aria-label="选择页码">
      <input autoFocus aria-label="授权页码" placeholder="例如 1,3,5-12" value={value}
        onChange={event=>setValue(event.target.value)} onKeyDown={event=>{
          if(event.key==='Enter')submit()
          if(event.key==='Escape')choose(false)
        }}/>
      <button onClick={submit}>确定</button>
      <button onClick={()=>choose(false)}>取消</button>
      {error&&<small role="alert">{error}</small>}
    </div>}
  </div>
}
