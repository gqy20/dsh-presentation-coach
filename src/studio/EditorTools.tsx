import {useEffect,useMemo,useRef,useState} from 'react'
import {batchPages,fields,replaceText,search,type Field,type PageAction} from './editor-ops'
import type {Deck,Page} from './model'

export type EditorTool='pages'|'search'|'replace'|'help'
function visibleMatches(...args:Parameters<typeof search>){
  return search(...args).filter(hit=>args[0].pages[hit.number-1].canvas?.mode!=='free'||(hit.field!=='body'&&hit.field!=='title'))
}
type Props={deck:Deck;id:string;mode:EditorTool;close:()=>void;go:(id:string)=>void;commit:(pages:Page[],id:string,message:string)=>Deck}
export function EditorTools({deck,id,mode,close,go,commit}:Props){
  const dialog=useRef<HTMLDialogElement>(null)
  const [tab,setTab]=useState<EditorTool>(mode==='replace'?'search':mode)
  const original=useRef(deck)
  const [ids,pick]=useState([id])
  const [ask,confirm]=useState(false)
  const [error,fail]=useState('')
  const [before,destination]=useState('')
  const anchor=useRef(deck.pages.findIndex(p=>p.id===id))
  const [query,find]=useState(''),[value,replace]=useState('')
  const [field,scope]=useState<Field|'all'>('all')
  const [sensitive,matchCase]=useState(false),[local,limit]=useState(false)
  const [index,point]=useState(0)
  useEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  useEffect(()=>{dialog.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()},[tab])
  const result=useMemo(()=>{
    try{return {hits:visibleMatches(deck,query,field,sensitive,local?id:undefined)}}
    catch(e){return {hits:[],error:(e as Error).message}}
  },[deck,query,field,sensitive,local,id])
  const hits=result.hits
  const at=index<hits.length?index:0
  const hit=hits[at]
  const line=hit?deck.pages[hit.number-1][hit.field]??'':''
  const selected=deck.pages.filter(p=>ids.includes(p.id))
  function apply(action:PageAction,keys=ids,to=before){
    try{
      if(original.current!==deck)throw Error('项目已更新，请关闭后重新打开')
      const {pages,active}=batchPages(deck,keys,action,to||undefined)
      commit(pages,active,'已处理 '+keys.length+' 页，可撤销')
      close()
    }catch(e){fail((e as Error).message)}
  }
  function changeText(all:boolean){
    try{
      if(original.current!==deck)throw Error('项目已更新，请关闭后重新打开')
      const matches=all?hits:[hit]
      const pages=replaceText(deck,matches,value)
      original.current=commit(pages,hit.id,'已替换 '+matches.length+' 处，可撤销')
      if(all||hits.length===1)close()
      else{
        const updated=visibleMatches(original.current,query,field,sensitive,local?id:undefined)
        const next=updated.findIndex(m=>m.number>hit.number||m.number===hit.number&&(
          m.field===hit.field?m.at>=hit.at+value.length:Object.keys(fields).indexOf(m.field)>Object.keys(fields).indexOf(hit.field)))
        point(Math.max(0,next))
        fail('')
      }
    }catch(e){fail((e as Error).message)}
  }
  function choose(keys:string[]){pick(keys);confirm(false);fail('');destination('')}
  function step(delta:number){if(hits.length)point((at+delta+hits.length)%hits.length)}
  return <dialog className="draft-batch" aria-label="编辑工具" ref={dialog} onCancel={close}
    onKeyDown={e=>{e.stopPropagation();if((e.ctrlKey||e.metaKey)&&['s','f'].includes(e.key.toLowerCase()))e.preventDefault()}} onDrop={e=>{e.preventDefault();e.stopPropagation()}}>
    <header>{(['pages','search','help'] as const).map((name,i)=><button type="button" key={name}
      aria-pressed={tab===name} onClick={()=>{setTab(name);fail('');confirm(false)}}>{['页面管理','查找替换','快捷键'][i]}</button>)}
      <button type="button" aria-label="关闭编辑工具" onClick={close}>×</button></header>
    {tab==='pages'?<>
      <div className="batch-row">
        <strong>已选 {selected.length} / {deck.pages.length}</strong>
        <button onClick={()=>choose(deck.pages.map(p=>p.id))}>全选</button>
        <button onClick={()=>choose(deck.pages.filter(p=>!ids.includes(p.id)).map(p=>p.id))}>反选</button>
        <button onClick={()=>choose([])}>清空</button>
      </div>
      <small>按 Shift 连选，拖动页码到目标页之前。双击标题跳转。</small>
      <div className="batch-list">
        {deck.pages.map((p,i)=><div key={p.id} draggable data-picked={ids.includes(p.id)}
          onDragStart={e=>{e.dataTransfer.setData('application/x-coach-page',p.id);e.dataTransfer.effectAllowed='move'}}
          onDragOver={e=>{e.preventDefault();e.currentTarget.dataset.drop='true'}}
          onDragLeave={e=>delete e.currentTarget.dataset.drop}
          onDrop={e=>{
            e.preventDefault();e.stopPropagation();delete e.currentTarget.dataset.drop
            const key=e.dataTransfer.getData('application/x-coach-page')
            if(!key)return
            const keys=ids.includes(key)?ids:[key]
            if(!keys.includes(p.id))apply('move',keys,p.id)
          }}>
          <input type="checkbox" aria-label={'选择第 '+(i+1)+' 页'} checked={ids.includes(p.id)} onChange={e=>{
            const start=anchor.current
            const shift=(e.nativeEvent as MouseEvent).shiftKey
            const range=shift?deck.pages.slice(Math.min(i,start),Math.max(i,start)+1).map(s=>s.id):[p.id]
            if(!shift)anchor.current=i
            choose(e.target.checked?[...new Set([...ids,...range])]:ids.filter(k=>!range.includes(k)))
          }}/>
          <button onClick={()=>choose(ids.includes(p.id)?ids.filter(k=>k!==p.id):[...ids,p.id])}
            onDoubleClick={()=>{go(p.id);close()}}>{i+1}　{p.hidden?'[备用] ':''}{p.title||'未命名页'}</button>
          <button onClick={()=>{go(p.id);close()}}>跳转</button>
        </div>)}
      </div>
      <fieldset disabled={!selected.length} className="batch-row">
        <select aria-label="移动位置" value={before} onChange={e=>destination(e.target.value)}>
          <option value="">到末尾</option>{deck.pages.map((p,i)=>!ids.includes(p.id)&&<option key={p.id} value={p.id}>第 {i+1} 页前</option>)}
        </select>
        <button onClick={()=>apply('move')}>移动</button><button onClick={()=>apply('copy')}>复制</button>
        <button onClick={()=>apply('hide')}>隐藏</button><button onClick={()=>apply('show')}>取消隐藏</button>
        <button onClick={()=>confirm(true)}>删除</button>
      </fieldset>
      {ask&&<div className="batch-row">删除选中的 {selected.length} 页？<button onClick={()=>apply('delete')}>确认删除</button><button onClick={()=>confirm(false)}>取消</button></div>}
    </>:tab==='search'?<>
      <input type="search" aria-label="查找文字" placeholder="输入查找文字" maxLength={500} value={query}
        onChange={e=>{find(e.target.value);point(0);fail('')}} onKeyDown={e=>{
          if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();step(e.shiftKey?-1:1)}
        }}/>
      <input aria-label="替换文字" placeholder="替换为（留空即删除）" maxLength={1000} value={value} onChange={e=>{replace(e.target.value);fail('')}}/>
      <div className="batch-row">
        <select aria-label="查找范围" value={field} onChange={e=>{scope(e.target.value as Field|'all');point(0)}}>
          <option value="all">所有文字</option>{Object.entries(fields).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select>
        <label><input type="checkbox" checked={local} onChange={e=>{limit(e.target.checked);point(0)}}/>仅本页</label>
        <label><input type="checkbox" checked={sensitive} onChange={e=>{matchCase(e.target.checked);point(0)}}/>区分大小写</label>
      </div>
      <small>跳过图片引用、链接地址、公式和代码。全稿包含备用页。</small>
      {deck.pages.some(page=>page.canvas)&&<small>画布文字请在「编辑图层」中修改。查找会跳过自由画布下方的模板文字。</small>}
      <p aria-live="polite">{hit?<>{at+1} / {hits.length} · 第 {hit.number} 页 · {fields[hit.field]}<br/>
        {line.slice(Math.max(0,hit.at-38),hit.at)}<mark>{line.slice(hit.at,hit.end)}</mark>{line.slice(hit.end,hit.end+38)}</>:result.error||(!query?'输入文字后查看匹配位置':'没有匹配项')}</p>
      <fieldset className="batch-row" disabled={!hit}>
        <button onClick={()=>step(-1)}>上一处</button><button onClick={()=>step(1)}>下一处</button>
        <button onClick={()=>{go(hit.id);close()}}>跳转</button><button onClick={()=>changeText(false)}>替换此处</button>
        <button onClick={()=>changeText(true)}>全部替换（{hits.length}）</button>
      </fieldset>
    </>:<div className="batch-help">
      <p>Ctrl / ⌘ + S　保存</p><p>Ctrl / ⌘ + Z　撤销　·　加 Shift 重做</p>
      <p>Ctrl / ⌘ + D　复制当前页</p><p>Ctrl / ⌘ + Enter　新增页面</p>
      <p>Ctrl / ⌘ + F　查找替换</p><p>F5　开始试讲　·　?　快捷键</p>
      <p>在预览区粘贴截图或拖入图片。科研配图页追加图片，其他页面已有内容时新建图文页。</p>
      <p>输入框保留系统撤销及粘贴。Esc 关闭。</p>
    </div>}
    {error&&<p role="alert">{error}</p>}
  </dialog>
}
