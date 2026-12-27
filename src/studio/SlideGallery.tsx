import {memo,useEffect,useRef,useState} from 'react'
import {numbers,type Deck} from './model'
import {layout,type Sheet} from './layout'
import {prepareFormulas} from './math-client'
import {Drawing} from './Preview'
import {reviewPixels,visualReview,type VisualIssue} from './visual-review'

const filters=['全部','节奏对照','有提示'] as const
type Filter=typeof filters[number]
type Report={deck:Deck;sheets:Sheet[];issues:VisualIssue[];error?:string}
const Thumbnail=memo(function Thumbnail({sheet}:{sheet?:Sheet}){
  return <span className="gallery-slide" aria-hidden="true">{sheet&&<svg className="draft-canvas" viewBox="0 0 1280 720"><Drawing items={sheet.items}/></svg>}</span>
})

export function SlideGallery({deck,active,close,go}:{deck:Deck;active:number;close:()=>void;go:(id:string)=>void}){
  const modal=useRef<HTMLDialogElement>(null),grid=useRef<HTMLDivElement>(null)
  const [filter,setFilter]=useState<Filter>('全部')
  const [visible,setVisible]=useState(new Set<number>())
  const [report,setReport]=useState<Report>()
  const current=report?.deck===deck?report:undefined
  const issues=current?.issues??[]
  const all=new Set(issues.map(i=>i.page)),rhythm=new Set(issues.flatMap(i=>i.code==='REPEATED_LAYOUT'?[i.page-2,i.page-1,i.page]:i.code==='DENSITY_SPIKE'?[i.page-1,i.page,i.page+1]:[]))
  const pages=filter==='全部'?undefined:filter==='节奏对照'?rhythm:all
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
    root.querySelectorAll('button').forEach(button=>observer.observe(button))
    return ()=>observer.disconnect()
  },[deck,filter,active])
  return <dialog className="draft-batch draft-gallery" ref={modal} aria-label="全稿对照" onCancel={close} onKeyDown={e=>e.stopPropagation()} onDrop={e=>{e.preventDefault();e.stopPropagation()}}>
    <header><strong>全稿对照</strong><small role="status">{ready?`共 ${completed} 页 · ${all.size} 页有提示`:`正在检查 ${completed} / ${deck.pages.length} 页`}</small>
      <button aria-label="关闭全稿对照" onClick={close}>×</button></header>
    <div className="batch-row" role="group" aria-label="筛选页面">
      {filters.map((name,i)=><button key={name} disabled={i!==0&&!ready} aria-pressed={name===filter} onClick={()=>setFilter(name)}>{name} {i===0?deck.pages.length:i===1?rhythm.size:all.size}</button>)}
      <small>{filter==='节奏对照'?'含相邻对照页 · ':''}点击缩略图回到该页编辑</small>
    </div>
    {current?.error&&<p role="alert">{current.error}</p>}
    {ready&&pages?.size===0&&<p role="status">未发现此类提示。</p>}
    <div ref={grid} className="gallery-grid">
      {deck.pages.map((page,index)=>{
        const n=index+1
        if(pages&&!pages.has(n))return null
        const notes=issues.filter(issue=>issue.page===n)
        return <button key={page.id} type="button" aria-current={active===n?'page':undefined} data-number={n} onClick={()=>go(page.id)}>
          <Thumbnail sheet={visible.has(n)?current?.sheets[index]:undefined}/>
          <span className="gallery-label"><b>第 {n} 页{page.hidden?' · 隐藏':''}</b><span title={page.title}>{page.title}</span></span>
          {notes.map((issue,i)=><small key={i}>{issue.message}</small>)}
        </button>
      })}
    </div>
  </dialog>
}
