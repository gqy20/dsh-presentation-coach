import {pathData} from './diagram'
import {routePaint} from './route'
import {Fragment,memo,useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {useFormulas} from './math-client'
import {layout,type Sheet} from './layout'
import type { Deck } from './model'
import {arrowPath,drawables,fontFamily,type Element as Item} from './geometry'
import {runPreviewAnimations,type PreviewPlayback} from './preview-animations'

const previewCache=new WeakMap<Deck,Map<number,{source?:Sheet;ready:boolean;sheet:Sheet}>>()

export function prefetchPreview(deck:Deck,index:number){
  if(index<0||index>=deck.pages.length||deck.pages[index].hidden)return
  const cache=previewCache.get(deck)??new Map<number,{source?:Sheet;ready:boolean;sheet:Sheet}>()
  previewCache.set(deck,cache)
  if(cache.has(index))return
  try{cache.set(index,{ready:false,sheet:layout(deck,index)})}catch{}
}

export function Preview({deck,index,sheet,playable,play,onPlayEnd}:{deck:Deck;index:number;sheet?:Sheet;playable?:boolean;play?:PreviewPlayback|null;onPlayEnd?:()=>void}){
  const page=deck.pages[index]
  const ready=useFormulas(deck)
  const root=useRef<HTMLDivElement>(null)
  const source=sheet&&!(ready&&sheet.mathPending)?sheet:undefined
  const renderKey=String(index)+'-'+(source?'sheet':'layout')+'-'+(ready?'ready':'pending')
  const [rendered,setRendered]=useState<{key:string;sheet?:Sheet;error?:string}>({key:''})
  const [attempt,setAttempt]=useState(0)
  useEffect(()=>{
    let live=true
    const cache=previewCache.get(deck)??new Map<number,{source?:Sheet;ready:boolean;sheet:Sheet}>()
    previewCache.set(deck,cache)
    const cached=cache.get(index)
    if(cached&&cached.source===source&&cached.ready===ready){setRendered({key:renderKey,sheet:cached.sheet});return}
    setRendered({key:renderKey})
    const frame=requestAnimationFrame(()=>{
      try{
        const next=source??layout(deck,index)
        cache.set(index,{source,ready,sheet:next})
        if(live)setRendered({key:renderKey,sheet:next})
      }catch(error){
        if(live)setRendered({key:renderKey,error:error instanceof Error?error.message:'页面预览失败'})
      }
    })
    return ()=>{live=false;cancelAnimationFrame(frame)}
  },[deck,index,source,ready,renderKey,attempt])
  const sheetNow=rendered.key===renderKey?rendered.sheet:undefined
  const canvas=sheetNow&&<Canvas sheet={sheetNow} title={page?.title??''} index={index}/>
  useLayoutEffect(()=>{
    const token=play?.token
    if(!play?.animations.length||token===undefined||!sheetNow)return
    const svg=root.current?.querySelector('svg.draft-canvas') as SVGSVGElement|null
    if(!svg){onPlayEnd?.();return}
    const run=runPreviewAnimations(svg,play.animations,!!play.manual,play.onVisible,play.resume)
    if(play.manual)play.manual.current=run.next
    let live=true
    run.finished.then(()=>{if(live)onPlayEnd?.()})
    return ()=>{live=false;if(play.manual)play.manual.current=null;run.cancel()}
  },[play?.token,index,deck,sheetNow])
  if(!page)return <PreviewPending index={index} error="页面不存在" retry={()=>{}}/>
  if(!sheetNow)return <div ref={root}><PreviewPending index={index} error={rendered.key===renderKey?rendered.error:undefined} retry={()=>{previewCache.get(deck)?.delete(index);setAttempt(value=>value+1)}}/></div>
  const data=playable&&page?.clip&&deck.assets?.[page.clip]?.data
  if(!data)return <div ref={root}>{canvas}</div>
  const Player=data.startsWith('data:video/')?'video':'audio'
  return <div ref={root} style={{position:'relative',width:'100%'}}>{canvas}
    <Player key={page.id} controls preload="metadata" src={data} onKeyDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()}
      style={{position:'absolute',left:'15%',top:'11.6667%',width:'70%',height:'70%',background:'#192e33'}}/>
  </div>
}
function PreviewPending({index,error,retry}:{index:number;error?:string;retry:()=>void}){
  return <div className={'draft-preview-pending'+(error?' is-error':'')} role={error?'alert':'status'} aria-label={error?'页面预览失败':'正在加载第 '+(index+1)+' 页'}>
    <span className="draft-preview-mark" aria-hidden="true">{error?'!':'·'}</span>
    <span className="draft-preview-title">{error?'页面预览失败':'正在加载页面'}</span>
    <small>{error?error:'正在准备画布与图片'}</small>
    {error&&<button type="button" onClick={retry}>重新加载</button>}
  </div>
}
const Canvas=memo(function Canvas({sheet,title,index}:{sheet:Sheet;title:string;index:number}){
  return <svg className="draft-canvas" viewBox="0 0 1280 720" role="img"
    aria-label={'预览第 '+(index+1)+' 页 '+title}>
    <Drawing items={sheet.items}/>
  </svg>
})

export function Drawing({items}:{items:Item[]}){
  const prefix=useId()
  return <>{drawables(items).map((n,i)=>{
      const id=n.id?{'data-coach-id':n.id,'data-focus':n.role==='chartFocus'?1:0,'data-series':n.seriesIndex,'data-category':n.categoryIndex}:{}
      if(n.kind==='image'&&n.crop)return <svg key={i} {...id} x={n.x} y={n.y} width={n.w} height={n.h} overflow="hidden">
        <image x={-n.crop.x*n.w/n.crop.size} y={-n.crop.y*n.h/n.crop.sizeY} width={n.w/n.crop.size} height={n.h/n.crop.sizeY} href={n.data}/>
      </svg>
      if(n.kind==='image')return <image key={i} {...id} x={n.x} y={n.y} width={n.w} height={n.h} href={n.data}/>
      if(n.kind==='rect'&&n.route){
        const {path,tips,dash,width}=routePaint(n)
        return <g key={i} {...id} opacity={n.opacity}>
          <path d={pathData(path)} fill="none" stroke={'#'+n.color} strokeWidth={width} strokeDasharray={dash?.join(' ')} strokeLinejoin="round"/>
          {tips&&<path d={tips} fill={'#'+n.color}/>}
        </g>
      }
      if(n.kind==='rect'&&n.path)return <path key={i} {...id} transform={'translate('+n.x+' '+n.y+')'} d={pathData(n.path)} fill={n.solid?'#'+n.color:'none'} stroke={n.solid?'none':'#'+n.color} strokeWidth={2.5}/>
      if(n.kind==='rect'){
        const g=n.gradient,gradientId=prefix+'-fill-'+i
        const paint={...id,fill:g?`url(#${gradientId})`:'#'+n.color,fillOpacity:n.opacity,
          ...(n.stroke&&{stroke:'#'+n.stroke,strokeWidth:1.5,strokeOpacity:n.opacity})}
        const shape=n.arrow?<path {...paint} d={arrowPath(n)}/>:
          n.shape==='circle'?<ellipse {...paint} cx={n.x+n.w/2} cy={n.y+n.h/2} rx={n.w/2} ry={n.h/2}/>:
          n.shape==='diamond'?<polygon {...paint} points={[n.x+n.w/2,n.y,n.x+n.w,n.y+n.h/2,n.x+n.w/2,n.y+n.h,n.x,n.y+n.h/2].join(' ')}/>:
          <rect {...paint} rx={n.radius} x={n.x} y={n.y} width={n.w} height={n.h}/>
        return <Fragment key={i}>{g&&<defs><linearGradient id={gradientId}>
          <stop offset="0" stopColor={'#'+n.color} stopOpacity={g.fromOpacity}/>
          <stop offset="1" stopColor={'#'+g.to} stopOpacity={g.toOpacity}/>
        </linearGradient></defs>}{shape}</Fragment>
      }
      return <text key={i} {...id} x={n.x+(n.align==='right'?n.w:n.align?n.w/2:0)} textAnchor={n.align==='right'?'end':n.align?'middle':'start'} y={n.y+n.size} fill={'#'+n.color} fontSize={n.size}
        fontFamily={fontFamily(n.font)} letterSpacing={n.tracking} fontWeight={n.bold?700:400} xmlSpace="preserve">
        {n.runs?n.runs.map((run,index)=><tspan key={index} fontStyle={run.italic?'italic':undefined} fontWeight={run.bold||n.bold?700:400}
          fill={run.color?'#'+run.color:undefined} fontSize={run.size} letterSpacing={run.tracking}
          fontFamily={run.font?fontFamily(run.font):undefined}>{run.text}</tspan>):n.value}
      </text>
    })}</>
}
