import type {Animation} from './animations'

const CLICK_GAP=700
type Running=ReturnType<Element['animate']>

export type PreviewPlayback={animations:Animation[];token:number}

// Mirrors the export grouping: click groups run one after another (a click gap stands in for
// the click), after-previous effects wait for the previous duration, with-previous run in parallel.
export function runPreviewAnimations(svg:SVGSVGElement,list:Animation[]):{finished:Promise<unknown>;cancel:()=>void}{
  const groups:Animation[][]=[]
  for(const a of list){
    if(!groups.length||a.trigger==='click')groups.push([a])
    else groups[groups.length-1].push(a)
  }
  const running:Running[]=[]
  let cursor=0
  for(const group of groups){
    const subs:Animation[][]=[]
    for(const a of group){
      if(!subs.length||a.trigger==='after')subs.push([a])
      else subs[subs.length-1].push(a)
    }
    let start=cursor
    for(const sub of subs){
      for(const a of sub)running.push(...apply(svg,a,start))
      start+=Math.round((sub[sub.length-1].duration??.5)*1000)
    }
    cursor=start+CLICK_GAP
  }
  const total=cursor
  let timer:ReturnType<typeof setTimeout>|undefined
  const finished=new Promise<void>(resolve=>{timer=setTimeout(resolve,total)})
  return {finished,cancel(){clearTimeout(timer);for(const a of running)try{a.cancel()}catch{}}}
}

function apply(svg:SVGSVGElement,a:Animation,delay:number):Running[]{
  const nodes=Array.from(svg.querySelectorAll('[data-coach-id="'+a.target+'"]')) as SVGElement[]
  if(!nodes.length)return []
  const duration=Math.round((a.duration??.5)*1000),dir=a.direction??'left'
  return nodes.flatMap(node=>{
    node.style.transformBox='fill-box'
    node.style.transformOrigin='center'
    if(a.effect==='appear')return [node.animate([{opacity:0},{opacity:0,offset:.98},{opacity:1}],{duration:Math.max(40,duration),delay,fill:'both'})]
    if(a.effect==='fade')return [node.animate([{opacity:0},{opacity:1}],{duration,delay,fill:'both'})]
    if(a.effect==='zoom')return [node.animate([{transform:'scale(0)',opacity:0},{transform:'scale(1)',opacity:1}],{duration,delay,fill:'both',easing:'ease-out'})]
    if(a.effect==='wipe'){
      const inset=dir==='bottom'?'inset(100% 0 0 0)':dir==='top'?'inset(0 0 100% 0)':dir==='left'?'inset(0 100% 0 0)':'inset(0 0 0 100%)'
      return [node.animate([{clipPath:inset,opacity:1},{clipPath:'inset(0 0 0 0)',opacity:1}],{duration,delay,fill:'both'})]
    }
    const {width,height}=safeBBox(node)
    const dx=dir==='left'?-(width+40):dir==='right'?width+40:0,dy=dir==='top'?-(height+40):dir==='bottom'?height+40:0
    return [node.animate([{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'translate(0,0)'}],{duration,delay,fill:'both',easing:'ease-out'})]
  })
}
function safeBBox(node:SVGElement){try{return (node as SVGGraphicsElement).getBBox()}catch{return {width:0,height:0}}}
