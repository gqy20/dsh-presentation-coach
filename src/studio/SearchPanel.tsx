import {useMemo,useRef,useState} from 'react'
import {fields,replaceText,search,type Field,type Hit} from './editor-ops'
import type {Deck,Page} from './model'
import {Icon} from './Tools'

type Props={deck:Deck;id:string;expanded:boolean;original:{current:Deck};close:()=>void;
  go:(id:string,hit?:Hit)=>void;commit:(pages:Page[],id:string,message:string)=>Deck}

export function SearchPanel({deck,id,expanded,original,close,go,commit}:Props){
  const input=useRef<HTMLInputElement>(null)
  const [query,find]=useState(''),[value,replace]=useState('')
  const [field,scope]=useState<Field|'all'>('all')
  const [sensitive,matchCase]=useState(false),[local,limit]=useState(false)
  const [index,point]=useState(0),[error,fail]=useState(''),[open,toggle]=useState(expanded)
  const result=useMemo(()=>{
    try{return {hits:search(deck,query,field,sensitive,local?id:undefined)}}
    catch(e){return {hits:[],error:(e as Error).message}}
  },[deck,query,field,sensitive,local,id])
  const hits=result.hits,at=index<hits.length?index:0,hit=hits[at]
  const editable=hits.filter(item=>!item.readOnly),skipped=hits.length-editable.length
  const label=open?'收起替换':'展开替换'
  function step(delta=0){
    fail('');point(delta&&hits.length?(at+delta+hits.length)%hits.length:0)
  }
  function changeText(all:boolean){
    try{
      if(original.current!==deck)throw Error('项目已更新，请关闭后重新打开')
      const matches=all?editable:[hit]
      const pages=replaceText(deck,matches,value)
      original.current=commit(pages,matches[0].id,'已替换 '+matches.length+' 处，可撤销')
      if(all||hits.length===1){close();return}
      const updated=search(original.current,query,field,sensitive,local?id:undefined)
      const next=updated.findIndex(m=>m.number>hit.number||m.number===hit.number&&(
        m.order>hit.order||m.order===hit.order&&m.at>=hit.at+value.length))
      point(Math.max(0,next));fail('')
    }catch(e){fail((e as Error).message)}
  }
  return <section className="draft-find" aria-label="查找" onKeyDown={e=>{
    if(e.nativeEvent.isComposing)return
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
      e.preventDefault();if(e.shiftKey)toggle(true);input.current?.select()
    }
  }}>
    <div className="find-line">
      <button type="button" aria-label={label} title={label} aria-expanded={open} onClick={()=>toggle(!open)}><Icon name="right"/></button>
      <div className="find-input"><Icon name="search"/>
        <input ref={input} type="search" aria-label="查找文字" placeholder="查找" value={query} onChange={e=>{find(e.target.value);step()}}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();step(e.shiftKey?-1:1)}}}/>
        <span role="status">{hit?`${at+1} / ${hits.length}`:query.trim()&&!result.error?'无匹配':''}</span>
      </div>
      <button type="button" aria-label="上一处" title="上一处 · Shift + Enter" disabled={hits.length<2} onClick={()=>step(-1)}><Icon name="up"/></button>
      <button type="button" aria-label="下一处" title="下一处 · Enter" disabled={hits.length<2} onClick={()=>step(1)}><Icon name="lower"/></button>
    </div>
    {open&&<div className="find-replace">
      <input aria-label="替换文字" placeholder="替换为（留空删除）" value={value} onChange={e=>{replace(e.target.value);fail('')}}/>
      <button type="button" disabled={!hit||hit.readOnly} onClick={()=>changeText(false)}>替换此处</button>
      <button type="button" disabled={!editable.length} onClick={()=>changeText(true)}>全部替换（{editable.length}）</button>
    </div>}
    <div className="find-options">
      <select aria-label="查找范围" value={field} onChange={e=>{scope(e.target.value as Field|'all');step()}}>
        <option value="all">所有文字</option>
        {Object.entries(fields).map(([key,name])=><option value={key} key={key}>{name}</option>)}
      </select>
      <label><input type="checkbox" checked={local} onChange={e=>{limit(e.target.checked);step()}}/>仅本页</label>
      <label><input type="checkbox" checked={sensitive} onChange={e=>{matchCase(e.target.checked);step()}}/>区分大小写</label>
      {open&&skipped>0&&<small>跳过 {skipped} 处只读内容</small>}
    </div>
    {hit&&<button type="button" className="find-hit" title="跳转" onClick={()=>{close();go(hit.id,hit)}}>
      <span>第 {hit.number} 页 · {fields[hit.field]}{deck.pages[hit.number-1].hidden&&' · 备用页'}{hit.readOnly&&' · 只读'}<Icon name="right"/></span>
      {hit.at>32&&'…'}{hit.line.slice(Math.max(0,hit.at-32),hit.at)}<mark>{hit.line.slice(hit.at,hit.end)}</mark>{hit.line.slice(hit.end,hit.end+40)}{hit.line.length>hit.end+40&&'…'}
    </button>}
    {(error||result.error)&&<p role="alert">{error||result.error}</p>}
  </section>
}
