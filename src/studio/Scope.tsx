import {useState} from 'react'
import {pageRange,type Scope} from './batch'
import type {Deck} from './model'

export type Grant={scope:Scope;ids?:string[]}
export function ScopePicker({draft,grant,change}:{draft:Deck;grant:Grant;change:(value:Grant)=>void}){
  const [choosing,choose]=useState(false)
  const [value,setValue]=useState('')
  const [error,fail]=useState('')
  const selected=draft.pages.flatMap((page,index)=>grant.ids?.includes(page.id)?[index+1]:[])
  function submit(){
    try{
      const ids=pageRange(value,draft.pages.length).map(number=>draft.pages[number-1].id)
      change({scope:'selected',ids})
      choose(false)
    }catch(error){fail((error as Error).message)}
  }
  return <div className="draft-scope">
    <select aria-label="关联范围" title="会话模型可读取并修改范围内的页面" value={grant.scope}
      onChange={event=>{
        const scope=event.target.value as Scope|'choose'
        if(scope==='selected'||scope==='choose'){
          setValue(selected.join(','));fail('');choose(true)
        }else{choose(false);change({scope})}
      }}>
      <option value="page">当前页</option>
      <option value="selected">{grant.scope==='selected'?'已选 '+selected.length+' 页':'选定页面'}</option>
      {grant.scope==='selected'&&<option value="choose">调整页码…</option>}
      <option value="all">整份项目</option>
    </select>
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
