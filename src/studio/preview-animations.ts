import type {Animation} from './animations'

const CLICK_GAP=700
type Running=ReturnType<Element['animate']>

export type PreviewPlayback={animations:Animation[];token:number;manual?:{current:(()=>void)|null}}

// Mirrors the export grouping: click groups run one after another (a click gap stands in for
// the click), after-previous effects wait for the previous duration, with-previous run in parallel.
export function runPreviewAnimations(svg:SVGSVGElement,list:Animation[],manual=false){
  type Step=Animation&{part?:number}
  const groups:Step[][]=[]
  for(const entry of list){
    const build=entry.build
    const split=build&&build!=='one'&&!['spin','pulse','blink'].includes(entry.effect)
    const parts=split?Array.from(svg.querySelectorAll('[data-coach-id="'+entry.target+'"][data-'+build+']'),el=>Number(el.getAttribute('data-'+build))):[]
    const count=parts.length?Math.max(...parts)+1:1
    for(let i=0;i<count;i++){
      const a:Step={...entry,part:count>1?i:undefined,trigger:i?'click':entry.trigger}
      if(!groups.length||a.trigger==='click')groups.push([a])
      else groups[groups.length-1].push(a)
    }
  }
  const running:Running[]=[]
  const batches:Running[][]=[]
  let cursor=0
  for(const group of groups){
    const subs:Step[][]=[]
    for(const a of group){
      if(!subs.length||a.trigger==='after')subs.push([a])
      else subs[subs.length-1].push(a)
    }
    const first=running.length
    let start=manual?0:cursor
    for(const sub of subs){
      for(const a of sub)running.push(...apply(svg,a,start+Math.round((a.delay??0)*1000)))
      start+=Math.max(...sub.map(a=>Math.round(((a.delay??0)+(a.duration??.5)*(a.repeat??1))*1000)))
    }
    if(manual){
      const batch=running.slice(first)
      for(const effect of batch){effect.pause();effect.currentTime=0}
      batches.push(batch)
    }
    cursor=start+CLICK_GAP
  }
  let complete!:()=>void
  const finished=new Promise<void>(resolve=>{complete=resolve})
  const timer=manual&&batches.length?undefined:setTimeout(complete,cursor)
  let index=0
  function next(){
    if(index>=batches.length)return
    if(index)for(const effect of batches[index-1])effect.finish()
    const batch=batches[index++]
    for(const effect of batch)effect.play()
    if(index===batches.length)Promise.allSettled(batch.map(a=>a.finished)).then(complete)
  }
  return {finished,next,cancel(){
    index=batches.length
    clearTimeout(timer)
    for(const a of running)a.cancel()
    complete()
  }}
}

function apply(svg:SVGSVGElement,a:Animation&{part?:number},delay:number):Running[]{
  const nodes=Array.from(svg.querySelectorAll('[data-coach-id="'+a.target+'"]')) as SVGElement[]
  if(!nodes.length)return []
  const duration=Math.round((a.duration??.5)*1000),dir=a.direction??'left'
  return nodes.flatMap(node=>{
    if(a.part!==undefined){
      const index=node.getAttribute('data-'+a.build)
      if(index===null&&a.build==='category'&&node.tagName==='path'&&node.hasAttribute('data-series')){
        const path=node as SVGPathElement
        const length=path.getTotalLength()
        if(a.part===0)return []
        const points=(path.getAttribute('d')??'').trim().split(/[ML]/).slice(1).map(p=>p.trim().split(/\s+/).map(Number))
        const distances=points.map(([x,y],i)=>i?Math.hypot(x-points[i-1][0],y-points[i-1][1]):0)
        const d=distances[a.part]
        const from=length-distances.slice(0,a.part).reduce((sum,v)=>sum+v,0)
        return [node.animate([{strokeDasharray:String(length),strokeDashoffset:String(from)},{strokeDasharray:String(length),strokeDashoffset:String(from-d)}],
          {duration,delay,iterations:a.repeat??1,fill:a.part===1?'both':'forwards'})]
      }
      if(Number(index)!==a.part)return []
    }
    node.style.transformBox='fill-box'
    node.style.transformOrigin='center'
    const emphasis={duration,delay,iterations:a.repeat??1,easing:'ease-in-out'}
    if(a.effect==='spin')return [node.animate([{rotate:'0deg'},{rotate:'360deg'}],emphasis)]
    if(a.effect==='pulse')return [node.animate([{scale:'1'},{scale:'1.15'},{scale:'1'}],emphasis)]
    if(a.effect==='blink')return [node.animate([{opacity:1},{opacity:.25},{opacity:1}],emphasis)]
    if(a.effect==='appear')return [node.animate([{opacity:0},{opacity:0,offset:.98},{opacity:1}],{duration:Math.max(40,duration),iterations:a.repeat??1,delay,fill:'both'})]
    if(a.effect==='fade')return [node.animate([{opacity:0},{opacity:1}],{duration,delay,iterations:a.repeat??1,fill:'both'})]
    if(a.effect==='zoom')return [node.animate([{transform:'scale(0)',opacity:0},{transform:'scale(1)',opacity:1}],{duration,delay,iterations:a.repeat??1,fill:'both',easing:'ease-out'})]
    if(a.effect==='wipe'){
      const inset=dir==='bottom'?'inset(100% 0 0 0)':dir==='top'?'inset(0 0 100% 0)':dir==='left'?'inset(0 100% 0 0)':'inset(0 0 0 100%)'
      return [node.animate([{clipPath:inset,opacity:1},{clipPath:'inset(0 0 0 0)',opacity:1}],{duration,delay,iterations:a.repeat??1,fill:'both'})]
    }
    const {width,height}=safeBBox(node)
    const dx=dir==='left'?-(width+40):dir==='right'?width+40:0,dy=dir==='top'?-(height+40):dir==='bottom'?height+40:0
    return [node.animate([{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'translate(0,0)'}],{duration,delay,iterations:a.repeat??1,fill:'both',easing:'ease-out'})]
  })
}
function safeBBox(node:SVGElement){try{return (node as SVGGraphicsElement).getBBox()}catch{return {width:0,height:0}}}
