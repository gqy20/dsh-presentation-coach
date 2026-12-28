import {useEffect,useMemo,useRef,useState} from 'react'
import {standardize,type Category} from './consistency'
import {consistencySpec} from './consistency-spec'
import type {Deck} from './model'
import {Preview} from './Preview'
import {useFormulas} from './math-client'
import {DeckViews,type ViewProps} from './DeckViews'

const labels:Record<Category,string>={title:'标题与副标题位置',margin:'页边距',rule:'结论横线',summary:'结论位置与对齐',typography:'标题与结论字体字号'}
type Props={deck:Deck;number:number;disabled:boolean;close:()=>void;apply:(next:Deck,numbers:number[])=>void}

export function ConsistencyReview({deck,number,disabled,close,apply,openView}:Props&ViewProps){
  const modal=useRef<HTMLDialogElement>(null)
  const [base]=useState(deck)
  const spec=consistencySpec(base.design)
  const ready=useFormulas(base)
  const [categories,choose]=useState(()=>Object.keys(labels) as Category[])
  const [excluded,exclude]=useState<number[]>([])
  const [focus,show]=useState(number)
  const [error,fail]=useState('')
  useEffect(()=>{
    const node=modal.current!
    node.showModal()
    return ()=>node.close()
  },[])
  const review=useMemo(()=>{
    try{return {result:standardize(base,{categories})}}
    catch(e){return {error:(e as Error).message}}
  },[base,categories,ready])
  const {issues=[],changed=[],deck:next}=review.result??{}
  const affected=[...new Set(issues.map(issue=>issue.number))].sort((a,b)=>a-b)
  const selected=changed.filter(n=>!excluded.includes(n))
  const current=affected.includes(focus)?focus:affected[0]
  useEffect(()=>{
    modal.current?.querySelector('.batch-list [aria-current=page]')?.scrollIntoView({block:'nearest'})
  },[current,categories])
  const warning=deck!==base?'项目已更新，请关闭后重新检查。':review.error||error
  function commit(){
    if(!next||disabled||deck!==base||!selected.length)return
    // Keep unselected pages and all deck metadata exactly as they were reviewed.
    const pages=base.pages.map((page,i)=>selected.includes(i+1)?next.pages[i]:page)
    try{apply({...base,pages},selected)}catch(e){fail((e as Error).message)}
  }
  const clean=!warning&&!affected.length&&categories.length===Object.keys(labels).length
  const rules=<small>左右边距 {spec.margin} px · 横线距顶部 {spec.ruleY} px · 结论 {spec.summaryFont} {spec.summarySize} px，{{left:'左对齐',center:'居中',right:'右对齐'}[spec.summaryAlign]}</small>
  return <dialog ref={modal} aria-label="统一排版" className="draft-batch draft-consistency" data-clean={clean} onCancel={close}
    onKeyDown={e=>e.stopPropagation()} onDrop={e=>{e.preventDefault();e.stopPropagation()}}>
    <DeckViews active="consistency" label="统一排版" openView={openView} close={close}/>
    {clean?<section className="consistency-clean">
      <strong role="status">已检查 {base.pages.length} 页，未发现位置或字体差异</strong>
      <details><summary>查看检查规则</summary><p>{Object.values(labels).join('、')}</p>{rules}</details>
      <button onClick={()=>openView('gallery')}>查看颜色、构图与图片提示</button>
    </section>:<>
    {affected.length>0&&<strong aria-live="polite">位置与字体 · {affected.length} 页有差异</strong>}
    <fieldset aria-label="检查项目" className="batch-row">
      {(Object.keys(labels) as Category[]).map(key=><label key={key}><input type="checkbox" checked={categories.includes(key)}
        onChange={e=>{choose(e.target.checked?[...categories,key]:categories.filter(c=>c!==key));fail('')}}/>{labels[key]}</label>)}
    </fieldset>
    {rules}
    {warning&&<p role="alert">{warning}</p>}
    {next&&current!==undefined?<div className="consistency-body">
      <div className="consistency-pages">
        <div className="batch-row">
          <button onClick={()=>{exclude([]);fail('')}} disabled={selected.length===changed.length}>全选</button>
          <button onClick={()=>{exclude(changed);fail('')}} disabled={!selected.length}>清空</button>
        </div>
        <div className="batch-list" role="group" aria-label="有差异的页面">
          {affected.map(n=><div key={n} data-picked={n===current}>
            <input type="checkbox" aria-label={`应用到第 ${n} 页`} disabled={!changed.includes(n)} checked={selected.includes(n)}
              onChange={e=>{exclude(e.target.checked?excluded.filter(k=>k!==n):[...excluded,n]);show(n);fail('')}}/>
            <button aria-current={current===n?'page':undefined} title={base.pages[n-1].title} onClick={()=>show(n)}>
              第 {n} 页　{base.pages[n-1].title||'未命名页'}</button>
          </div>)}
        </div>
      </div>
      <section aria-label="排版对照">
        <strong>第 {current} 页 · {selected.includes(current)?'已选中':changed.includes(current)?'已排除，仅预览':'需手动调整'}</strong>
        <small className="consistency-scroll">下滑查看调整预览和差异</small>
        <div className="draft-pair">
          <section><h3>原稿</h3><Preview deck={base} index={current-1}/></section>
          <section><h3>调整预览</h3><Preview deck={next} index={current-1}/></section>
        </div>
        <ul>{issues.filter(issue=>issue.number===current).map((issue,i)=><li key={i}>
          {!issue.fixable&&<b>需手动调整 · </b>}{issue.message}</li>)}</ul>
      </section>
    </div>:!warning&&<p role="status">{categories.length?'已检查所选项目，未发现排版差异。':'请至少选择一个检查项目。'}</p>}
    {!!changed.length&&<footer className="batch-row"><small>仅调整可自动修正的项目，可一次撤销。</small>
      <button onClick={close}>取消</button><button className="consistency-apply" disabled={disabled||deck!==base||!selected.length} onClick={commit}>{selected.length?`应用到 ${selected.length} 页`:'应用'}</button>
    </footer>}
    </>}
  </dialog>
}
