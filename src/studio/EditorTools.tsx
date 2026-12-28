import {useEffect,useRef,useState} from 'react'
import {batchPages,type Hit,type PageAction} from './editor-ops'
import type {Deck,Page} from './model'
import {DeckViews,type ViewProps} from './DeckViews'
import {SearchPanel} from './SearchPanel'
import {Icon} from './Tools'

export type EditorTool='pages'|'search'|'replace'|'help'
type Props={deck:Deck;id:string;mode:EditorTool;close:()=>void;go:(id:string,hit?:Hit)=>void;commit:(pages:Page[],id:string,message:string)=>Deck}
export function EditorTools({deck,id,mode,close,go,commit,openView}:Props&ViewProps){
  const dialog=useRef<HTMLDialogElement>(null)
  const [tab,setTab]=useState(mode==='replace'?'search':mode)
  const original=useRef(deck)
  const [ids,pick]=useState([id])
  const [ask,confirm]=useState(false)
  const [error,fail]=useState('')
  const [before,destination]=useState('')
  const anchor=useRef(deck.pages.findIndex(p=>p.id===id))
  useEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  useEffect(()=>{
    dialog.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
    dialog.current?.querySelector('[aria-current=page]')?.scrollIntoView({block:'nearest'})
  },[tab])
  const selected=deck.pages.filter(p=>ids.includes(p.id))
  function apply(action:PageAction,keys=ids,to=before){
    try{
      if(original.current!==deck)throw Error('项目已更新，请关闭后重新打开')
      const {pages,active}=batchPages(deck,keys,action,to||undefined)
      commit(pages,active,'已处理 '+keys.length+' 页，可撤销')
      close()
    }catch(e){fail((e as Error).message)}
  }
  function choose(keys:string[]){pick(keys);confirm(false);fail('');destination('')}
  function select(index:number,shift:boolean,add:boolean,checked=true){
    const start=shift?anchor.current:index
    if(!shift)anchor.current=index
    const range=deck.pages.slice(Math.min(index,start),Math.max(index,start)+1).map(p=>p.id)
    if(!add)choose(range)
    else choose(checked?[...new Set([...ids,...range])]:ids.filter(k=>!range.includes(k)))
  }
  return <dialog className="draft-batch" aria-label="编辑工具" ref={dialog} onCancel={close}
    onKeyDown={e=>{e.stopPropagation();if((e.ctrlKey||e.metaKey)&&['s','f'].includes(e.key.toLowerCase()))e.preventDefault()}} onDrop={e=>{e.preventDefault();e.stopPropagation()}}>
    <DeckViews active={tab} close={close} label="编辑工具" openView={view=>{
      if(view==='gallery'||view==='consistency')openView(view)
      else{setTab(view);fail('');confirm(false)}
    }}/>
    {tab==='pages'?<>
      <div className="batch-row">
        <strong>已选 {selected.length} / {deck.pages.length}</strong>
        <button onClick={()=>choose(deck.pages.map(p=>p.id))}>全选</button>
        <button onClick={()=>choose(deck.pages.filter(p=>!ids.includes(p.id)).map(p=>p.id))}>反选</button>
        <button onClick={()=>choose([])}>清空</button>
      </div>
      <div className="batch-list page-picker">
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
          <input type="checkbox" aria-label={'选择第 '+(i+1)+' 页'} checked={ids.includes(p.id)} onChange={e=>select(i,(e.nativeEvent as MouseEvent).shiftKey,true,e.target.checked)}/>
          <button aria-current={p.id===id?'page':undefined} aria-pressed={ids.includes(p.id)} title={`${p.title} · 双击编辑，拖动排序`}
            onClick={e=>select(i,e.shiftKey,e.ctrlKey||e.metaKey,!ids.includes(p.id))}
            onDoubleClick={()=>{go(p.id);close()}}><span>{i+1}</span><span>{p.hidden?'[备用] ':''}{p.title||'未命名页'}</span></button>
          <button className="page-jump" aria-label={`跳转到第 ${i+1} 页`} title="跳转" onClick={()=>{go(p.id);close()}}><Icon name="right"/></button>
        </div>)}
      </div>
      <fieldset disabled={!selected.length} className="batch-row">
        <select aria-label="移动位置" value={before} onChange={e=>destination(e.target.value)}>
          <option value="">到末尾</option>{deck.pages.map((p,i)=>!ids.includes(p.id)&&<option key={p.id} value={p.id}>第 {i+1} 页前</option>)}
        </select>
        <button onClick={()=>apply('move')}>移动</button><button onClick={()=>apply('copy')}>复制</button>
        {selected.some(p=>!p.hidden)&&<button onClick={()=>apply('hide')}>隐藏</button>}
        {selected.some(p=>p.hidden)&&<button onClick={()=>apply('show')}>取消隐藏</button>}
        <button className="page-delete" onClick={()=>confirm(true)}>删除 {selected.length||''}</button>
      </fieldset>
      {ask&&<div className="batch-row">删除选中的 {selected.length} 页？<button className="page-delete" onClick={()=>apply('delete')}>确认删除</button><button onClick={()=>confirm(false)}>取消</button></div>}
    </>:tab==='search'?<SearchPanel deck={deck} id={id} expanded={mode==='replace'} close={close} go={go} commit={commit} original={original}/>:<div className="batch-help">
      <p>Ctrl / ⌘ + S　保存</p><p>Ctrl / ⌘ + Z　撤销　·　加 Shift 重做</p>
      <p>Ctrl / ⌘ + D　复制当前页</p><p>Ctrl / ⌘ + Enter　新增页面</p>
      <p>Ctrl / ⌘ + F　查找　·　加 Shift 展开替换</p><p>F5　开始试讲　·　?　快捷键</p>
      <p>列表中按 Shift 连选，Ctrl / ⌘ 多选。拖动排序，双击标题跳转。</p>
      <p>在预览区粘贴截图或拖入图片。科研配图页追加图片，其他页面已有内容时新建图文页。</p>
      <p>输入框保留系统撤销及粘贴。Esc 关闭。</p>
    </div>}
    {error&&<p role="alert">{error}</p>}
  </dialog>
}
