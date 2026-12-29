import {memo,useEffect,useMemo,useRef,useState,type CSSProperties} from 'react'
import {DeckViews,type ViewProps} from './DeckViews'
import {Icon} from './Tools'
import {numbers,type Deck} from './model'
import {layout,type Sheet} from './layout'
import {prepareFormulas} from './math-client'
import {Drawing} from './Preview'
import {reviewPixels,visualReview,type VisualIssue} from './visual-review'
import {storyAudit} from './story-audit'
import type {rehearsalAudit} from './rehearsal-audit'
import {defaultViewing,viewingReview,type Viewing} from './viewing'
import {Projection,ViewMode,ViewOptions,ViewRisks} from './ViewingControls'

const filters=['全部','节奏对照','有提示','讲述主线'] as const
type Trial=ReturnType<typeof rehearsalAudit>
export function trialSummary(row:Trial['pages'][number]){
  return [row.plannedSeconds!==undefined?`原计划 ${row.plannedSeconds} 秒`:`当前计划 ${row.currentSeconds} 秒`,
    row.plannedSeconds!==undefined&&row.plannedSeconds!==row.currentSeconds&&`当前计划 ${row.currentSeconds} 秒`,
    row.speechSeconds!==undefined&&`发言 ${row.speechSeconds} 秒`,row.dwellSeconds!==undefined&&`停留 ${row.dwellSeconds} 秒`,
    row.openEnd&&'末次停留未计',row.visits>1&&`回看 ${row.visits-1} 次`,row.changed&&'试讲后已改稿'].filter(Boolean).map((part,i)=><span className="trial-stat" key={i}>{part}</span>)
}
function StoryList({deck,sheets,trial,go,active}:{deck:Deck;sheets:Sheet[];trial?:Trial;go:(id:string)=>void;active:number}){
  const story=useMemo(()=>storyAudit(deck,sheets,sheets.map((_,i)=>i+1)),[deck,sheets])
  const [only,setOnly]=useState(false)
  const issues=[...story.issues,...(trial?.issues??[])]
  const marked=new Set(issues.map(i=>i.page))
  const rows=story.pages.filter(row=>!only||marked.has(row.number))
  return <section className="gallery-story" aria-label="讲述主线">
    <div className="batch-row">
      <span>连读 {story.pages.length} 页标题{story.hidden.length?` · 跳过 ${story.hidden.length} 张隐藏页`:''}</span>
      {marked.size>0&&<label><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/>只看建议页（{marked.size}）</label>}
    </div>
    {trial?.available&&<small>{trial.note}</small>}
    {story.truncated&&<small>已列出前 40 条提示，可在对话中按页检查。</small>}
    {!story.pages.length&&<p>所有页面均已隐藏。</p>}
    <div className="story-rows">
      {rows.map(row=>{
        const n=row.number,speech=trial?.pages.find(p=>p.number===n)
        return <button key={n} type="button" aria-current={active===n?'page':undefined} onClick={()=>go(deck.pages[n-1].id)}>
          <span className="story-number">第 {n} 页</span>
          <span className="story-title">{row.sectionName&&<small>{row.sectionName}</small>}{row.title||'未填写标题'}{row.outlineOnly&&<small>大纲标题</small>}</span>
          {speech&&<small>{trialSummary(speech)}</small>}
          {issues.filter(i=>i.page===n).map((item,i)=><span className="story-cue" key={i}>{item.message}</span>)}
          {story.checks.filter(i=>i.page===n).map(item=><small key={item.code}>{item.message}</small>)}
        </button>
      })}
    </div>
  </section>
}
type Filter=typeof filters[number]
type Report={deck:Deck;sheets:Sheet[];issues:VisualIssue[];error?:string}
const preference='coach.gallery.columns'
const ignoredByDeck=new WeakMap<Deck,Set<string>>()
function savedColumns(){
  try{
    const n=Number(localStorage.getItem(preference))
    if(Number.isInteger(n)&&n>=2&&n<=6)return n
  }catch{/* Storage may be disabled. */}
  return 3
}
function summarize(issues:VisualIssue[],ignored:Set<string>){
  const groups=new Map<string,{key:string;issue:VisualIssue;numbers:Set<number>}>()
  const notes=new Map<number,Set<string>>(),rhythm=new Set<number>()
  for(const issue of issues){
    const {code,level,message,page}=issue,key=[code,level,message].join('/')
    if(level==='suggestion'&&ignored.has(key))continue
    if(!groups.has(key))groups.set(key,{key,issue,numbers:new Set()})
    groups.get(key)!.numbers.add(page)
    if(!notes.has(page))notes.set(page,new Set())
    notes.get(page)!.add(message)
    if(code==='REPEATED_LAYOUT'||code==='DENSITY_SPIKE'){
      const end=code==='REPEATED_LAYOUT'?page:page+1
      for(let n=end-2;n<=end;n++)rhythm.add(n)
    }
  }
  return {groups:[...groups.values()].sort((a,b)=>Number(b.issue.level==='warning')-Number(a.issue.level==='warning')||b.numbers.size-a.numbers.size),notes,rhythm}
}
const Thumbnail=memo(function Thumbnail({sheet,view,large=false}:{sheet?:Sheet;view:Viewing;large?:boolean}){
  if(sheet&&view.mode!=='original')return <span className="gallery-slide"><Projection sheet={sheet} view={view} large={large}/></span>
  return <span className="gallery-slide" aria-hidden="true">{sheet&&<svg className="draft-canvas" viewBox="0 0 1280 720"><Drawing items={sheet.items}/></svg>}</span>
})

export function SlideGallery({deck,active,close,go,openView,trial}:{deck:Deck;active:number;close:()=>void;go:(id:string)=>void;trial?:Trial}&ViewProps){
  const modal=useRef<HTMLDialogElement>(null),grid=useRef<HTMLDivElement>(null)
  const [filter,setFilter]=useState<Filter>('全部')
  const [visible,setVisible]=useState(new Set<number>())
  const [report,setReport]=useState<Report>()
  const current=report?.deck===deck?report:undefined
  const [columns,resize]=useState(savedColumns)
  const [view,setView]=useState(defaultViewing)
  const projecting=view.mode!=='original'
  const reports=useMemo(()=>projecting?current?.sheets.map(sheet=>viewingReview(sheet,view)):undefined,[current,view,projecting])
  const [group,focusGroup]=useState('')
  const [ignored,updateIgnored]=useState(()=>ignoredByDeck.get(deck)??new Set<string>())
  const {groups,notes,rhythm}=useMemo(()=>summarize(current?.issues??[],ignored),[current,ignored])
  const story=filter==='讲述主线'
  const pages=filter==='全部'||story?undefined:filter==='节奏对照'?rhythm:groups.find(g=>g.key===group)?.numbers??notes
  function ignore(next:Set<string>){ignoredByDeck.set(deck,next);updateIgnored(next);focusGroup('')}
  const large=useRef<HTMLDialogElement>(null)
  const [zoom,setZoom]=useState(0)
  const sequence=deck.pages.map((_,i)=>i+1).filter(n=>!pages||pages.has(n))
  const at=sequence.indexOf(zoom)
  useEffect(()=>{
    if(zoom&&!large.current?.open)large.current?.showModal()
  },[zoom])
  const completed=current?.sheets.length??0,ready=completed===deck.pages.length
  useEffect(()=>{
    const node=modal.current!
    node.showModal()
    return ()=>node.close()
  },[])
  useEffect(()=>{
    // Yield between layout batches so large decks can be closed or navigated
    // immediately. Keep only SVGs near the viewport mounted.
    let stopped=false,frame=0
    const sections=numbers(deck),sheets:Sheet[]=[]
    const failed=(e:unknown)=>{if(!stopped)setReport({deck,sheets:sheets.slice(),issues:[],error:e instanceof Error?e.message:'无法检查页面'})}
    async function step(){
      if(stopped)return
      try{
        const start=performance.now(),limit=Math.min(sheets.length+8,deck.pages.length)
        do{
          const index=sheets.length,sheet=layout(deck,index,sections[index])
          if(!deck.pages[index].hidden)await reviewPixels(index+1,sheet)
          if(stopped)return
          sheets.push(sheet)
        }while(sheets.length<limit&&performance.now()-start<8)
        const done=sheets.length===deck.pages.length
        setReport({deck,sheets:sheets.slice(),issues:done?visualReview(deck,sheets):[]})
        if(!done)frame=requestAnimationFrame(step)
      }catch(e){failed(e)}
    }
    setFilter('全部')
    focusGroup('');updateIgnored(ignoredByDeck.get(deck)??new Set<string>())
    large.current?.close()
    void prepareFormulas(deck).then(()=>{if(!stopped)frame=requestAnimationFrame(step)},failed)
    return ()=>{stopped=true;cancelAnimationFrame(frame)}
  },[deck])
  useEffect(()=>{
    if(story)return
    const root=grid.current!
    root.scrollTop=0
    if(filter==='全部')root.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})
    const observer=new IntersectionObserver(entries=>setVisible(prev=>{
      const next=new Set(prev)
      for(const entry of entries){
        const n=Number((entry.target as HTMLElement).dataset.number)
        if(entry.isIntersecting)next.add(n);else next.delete(n)
      }
      return next
    }),{root,rootMargin:'120px 0px'})
    setVisible(new Set())
    root.querySelectorAll('button[data-number]').forEach(button=>observer.observe(button))
    return ()=>observer.disconnect()
  },[deck,filter,active,group,ignored,story])
  return <dialog className="draft-batch draft-gallery" ref={modal} aria-label="全稿对照" onCancel={close} onKeyDown={e=>e.stopPropagation()} onDrop={e=>{e.preventDefault();e.stopPropagation()}}>
    <DeckViews active="gallery" label="全稿对照" openView={openView} close={close}/>
    <div className="batch-row" role="group" aria-label="筛选页面">
      {filters.map((name,i)=>{
        if(name==='讲述主线')return <button key={name} disabled={!ready} aria-pressed={story} onClick={()=>setFilter(name)}>{name}</button>
        const count=[deck.pages.length,rhythm.size,notes.size][i]
        return count>0&&<button key={name} aria-pressed={name===filter} onClick={()=>{setFilter(name);focusGroup('')}}>{name} {count}</button>
      })}
      {!ready&&!current?.error&&<small role="status">正在检查 {completed} / {deck.pages.length} 页</small>}
      {!story&&!!ignored.size&&<button onClick={()=>ignore(new Set())}>恢复已忽略 ({ignored.size})</button>}
      {!story&&<ViewMode view={view} change={setView}/>}
      {!story&&<label className="gallery-columns">每行 {columns} 张<input type="range" min="2" max="6" value={columns} aria-label="每行缩略图数量" onChange={e=>{
        resize(e.target.valueAsNumber)
        try{localStorage.setItem(preference,e.target.value)}catch{/* Keep the in-memory setting. */}
      }}/></label>}
    </div>
    {!story&&<ViewOptions view={view} change={setView}/>}
    {current?.error&&<p role="alert">{current.error}</p>}
    {pages&&<div className="gallery-issues" aria-label="视觉提示">
      {groups.map(({key,issue,numbers})=>{
        if(filter==='节奏对照'&&!['DENSITY_SPIKE','REPEATED_LAYOUT'].includes(issue.code))return null
        return <div key={key}>
          <span title={issue.message}>{issue.message.split(/(#[a-f\d]{6})/i).map((part,i)=>i%2?<i key={i} role="img" aria-label={part} title={part} style={{background:part}}/>:part)}</span>
          {filter==='有提示'&&<button aria-pressed={group===key} title={`第 ${[...numbers].join('、')} 页`} onClick={()=>focusGroup(group===key?'':key)}>{numbers.size} 页</button>}
          {issue.level==='suggestion'&&<button title="当前稿件修改前忽略这组建议" onClick={()=>{
            ignore(new Set(ignored).add(key))
            if(groups.length===1||filter==='节奏对照'&&!groups.some(g=>g.key!==key&&['DENSITY_SPIKE','REPEATED_LAYOUT'].includes(g.issue.code)))setFilter('全部')
          }}>忽略</button>}
        </div>
      })}
    </div>}
    {story?current&&ready&&<StoryList deck={deck} trial={trial} active={active} sheets={current.sheets} go={go}/>:<div ref={grid} className="gallery-grid" style={{'--gallery-columns':columns} as CSSProperties}>
      {deck.pages.map((page,index)=>{
        const n=index+1
        if(pages&&!pages.has(n))return null
        const messages=notes.get(n)
        return <div key={page.id} className="gallery-tile"><button type="button" aria-current={active===n?'page':undefined} data-number={n} onClick={()=>go(page.id)}>
          <Thumbnail sheet={visible.has(n)?current?.sheets[index]:undefined} view={view}/>
          <span className="gallery-label"><b>第 {n} 页{page.hidden?' · 隐藏':''}</b><span title={page.title}>{page.title}</span>
            {messages&&<em role="img" aria-label={`${messages.size} 条提示`} title={[...messages].join('\n')}><Icon name="warning"/></em>}</span>
          <ViewRisks report={reports?.[index]}/>
        </button>
        <button className="gallery-expand" aria-label={`放大第 ${n} 页`} title="放大查看" disabled={!current?.sheets[index]} onClick={()=>setZoom(n)}><Icon name="expand"/></button></div>
      })}
    </div>}
    <dialog ref={large} aria-label="单页对照" data-simulation={projecting} className="gallery-large" onCancel={e=>e.stopPropagation()} onClose={()=>setZoom(0)} onKeyDown={e=>{
      if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
      if(e.key==='ArrowLeft'&&at>0)setZoom(sequence[at-1])
      if(e.key==='ArrowRight'&&current?.sheets[sequence[at+1]-1])setZoom(sequence[at+1])
    }}>
      {zoom>0&&<><Thumbnail key={zoom} sheet={current?.sheets[zoom-1]} view={view} large/><div className="batch-row">
        <button aria-label="上一页" disabled={at<=0} onClick={()=>setZoom(sequence[at-1])}><Icon name="left"/></button>
        <span aria-live="polite">第 {zoom} 页</span>
        <button aria-label="下一页" disabled={at===sequence.length-1||!current?.sheets[sequence[at+1]-1]} onClick={()=>setZoom(sequence[at+1])}><Icon name="right"/></button>
        <ViewMode view={view} change={setView}/>
        <button onClick={()=>go(deck.pages[zoom-1].id)}>编辑此页</button>
        <button title="返回缩略图 (Esc)" aria-label="返回缩略图" onClick={()=>large.current?.close()}><Icon name="shrink"/></button>
      </div><ViewOptions view={view} change={setView}/><ViewRisks large report={reports?.[zoom-1]}/></>}
    </dialog>
  </dialog>
}
