import {memo,useEffect,useMemo,useRef,useState,type CSSProperties} from 'react'
import {DeckViews,type ViewProps} from './DeckViews'
import {Icon} from './Tools'
import {numbers,type Deck} from './model'
import {layout,type Sheet} from './layout'
import {prepareFormulas} from './math-client'
import {Drawing} from './Preview'
import {reviewPixels,visualReview,type VisualIssue} from './visual-review'

const filters=['全部','节奏对照','有提示'] as const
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
const Thumbnail=memo(function Thumbnail({sheet}:{sheet?:Sheet}){
  return <span className="gallery-slide" aria-hidden="true">{sheet&&<svg className="draft-canvas" viewBox="0 0 1280 720"><Drawing items={sheet.items}/></svg>}</span>
})

export function SlideGallery({deck,active,close,go,openView}:{deck:Deck;active:number;close:()=>void;go:(id:string)=>void}&ViewProps){
  const modal=useRef<HTMLDialogElement>(null),grid=useRef<HTMLDivElement>(null)
  const [filter,setFilter]=useState<Filter>('全部')
  const [visible,setVisible]=useState(new Set<number>())
  const [report,setReport]=useState<Report>()
  const current=report?.deck===deck?report:undefined
  const [columns,resize]=useState(savedColumns)
  const [group,focusGroup]=useState('')
  const [ignored,updateIgnored]=useState(()=>ignoredByDeck.get(deck)??new Set<string>())
  const {groups,notes,rhythm}=useMemo(()=>summarize(current?.issues??[],ignored),[current,ignored])
  const pages=filter==='全部'?undefined:filter==='节奏对照'?rhythm:groups.find(g=>g.key===group)?.numbers??notes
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
  },[deck,filter,active,group,ignored])
  return <dialog className="draft-batch draft-gallery" ref={modal} aria-label="全稿对照" onCancel={close} onKeyDown={e=>e.stopPropagation()} onDrop={e=>{e.preventDefault();e.stopPropagation()}}>
    <DeckViews active="gallery" label="全稿对照" openView={openView} close={close}/>
    <div className="batch-row" role="group" aria-label="筛选页面">
      {filters.map((name,i)=>{
        const count=[deck.pages.length,rhythm.size,notes.size][i]
        return count>0&&<button key={name} aria-pressed={name===filter} onClick={()=>{setFilter(name);focusGroup('')}}>{name} {count}</button>
      })}
      {!ready&&!current?.error&&<small role="status">正在检查 {completed} / {deck.pages.length} 页</small>}
      {!!ignored.size&&<button onClick={()=>ignore(new Set())}>恢复已忽略 ({ignored.size})</button>}
      <label className="gallery-columns">每行 {columns} 张<input type="range" min="2" max="6" value={columns} aria-label="每行缩略图数量" onChange={e=>{
        resize(e.target.valueAsNumber)
        try{localStorage.setItem(preference,e.target.value)}catch{/* Keep the in-memory setting. */}
      }}/></label>
    </div>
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
    <div ref={grid} className="gallery-grid" style={{'--gallery-columns':columns} as CSSProperties}>
      {deck.pages.map((page,index)=>{
        const n=index+1
        if(pages&&!pages.has(n))return null
        const messages=notes.get(n)
        return <div key={page.id} className="gallery-tile"><button type="button" aria-current={active===n?'page':undefined} data-number={n} onClick={()=>go(page.id)}>
          <Thumbnail sheet={visible.has(n)?current?.sheets[index]:undefined}/>
          <span className="gallery-label"><b>第 {n} 页{page.hidden?' · 隐藏':''}</b><span title={page.title}>{page.title}</span>
            {messages&&<em role="img" aria-label={`${messages.size} 条提示`} title={[...messages].join('\n')}><Icon name="warning"/></em>}</span>
        </button>
        <button className="gallery-expand" aria-label={`放大第 ${n} 页`} title="放大查看" disabled={!current?.sheets[index]} onClick={()=>setZoom(n)}><Icon name="expand"/></button></div>
      })}
    </div>
    <dialog ref={large} aria-label="单页对照" className="gallery-large" onCancel={e=>e.stopPropagation()} onClose={()=>setZoom(0)} onKeyDown={e=>{
      if(e.key==='ArrowLeft'&&at>0)setZoom(sequence[at-1])
      if(e.key==='ArrowRight'&&current?.sheets[sequence[at+1]-1])setZoom(sequence[at+1])
    }}>
      {zoom>0&&<><Thumbnail sheet={current?.sheets[zoom-1]}/><div className="batch-row">
        <button aria-label="上一页" disabled={at<=0} onClick={()=>setZoom(sequence[at-1])}><Icon name="left"/></button>
        <span aria-live="polite">第 {zoom} 页</span>
        <button aria-label="下一页" disabled={at===sequence.length-1||!current?.sheets[sequence[at+1]-1]} onClick={()=>setZoom(sequence[at+1])}><Icon name="right"/></button>
        <button onClick={()=>go(deck.pages[zoom-1].id)}>编辑此页</button>
        <button title="返回缩略图 (Esc)" aria-label="返回缩略图" onClick={()=>large.current?.close()}><Icon name="shrink"/></button>
      </div></>}
    </dialog>
  </dialog>
}
