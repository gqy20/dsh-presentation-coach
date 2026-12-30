import {animationEffects,phase,timeline,type Animation} from './animations'

const CLICK_GAP=700
type Running=ReturnType<Element['animate']>

export type StepInfo={current:number;total:number;next:string;playing:boolean}
export type Resume={from:number;report:(info:StepInfo)=>void}
export type PreviewPlayback={resume?:Resume;animations:Animation[];token:number;manual?:{current:(()=>boolean)|null};onVisible?:(text:string)=>void}

// Mirrors the export grouping: click groups run one after another (a click gap stands in for
// the click), after-previous effects wait for the previous duration, with-previous run in parallel.
export function runPreviewAnimations(svg:Element,list:Animation[],manual=false,onVisible?:PreviewPlayback['onVisible'],resume?:Resume){
  const steps=timeline(list,a=>{
    const parts=Array.from(svg.querySelectorAll('[data-coach-id="'+a.target+'"][data-'+a.build+']'),el=>Number(el.getAttribute('data-'+a.build)))
    return parts.length?Math.max(...parts)+1:1
  })
  for(const step of steps){
    const part=(list[step.index] as import('../pptx/animations').ImportedEffect).officePart
    if(part){step.part=part.index;step.build=part.build}
  }
  // Read only painted text nodes. Never substitute the draft body for a hidden target.
  const completed=new Set<typeof steps[number]>()
  function publish(step?:typeof steps[number]){
    if(!onVisible)return
    if(step)completed.add(step)
    const visible=[]
    for(const node of svg.querySelectorAll('text,[data-office-text]')){
      const target=node.getAttribute('data-coach-id')
      const parent=node.parentElement?.closest('[data-coach-id]')?.getAttribute('data-coach-id')
      const relevant=steps.filter(a=>(a.target===target||a.target===parent)&&
        (a.part===undefined||Number(node.getAttribute('data-'+a.build))===a.part))
      if(relevant.some(a=>phase(a.effect)===0&&!completed.has(a)||phase(a.effect)===2&&completed.has(a)))continue
      visible.push(node.textContent??'')
    }
    onVisible(visible.join(' ').slice(0,5000))
  }
  const running:Running[]=[]
  const batches:Running[][]=[]
  let cursor=0,origin=0,live=true
  for(const step of steps){
    if(step.group>batches.length){
      batches.push([])
      origin=manual?0:cursor
    }
    const effects=apply(svg,step,origin+step.start)
    // Pause before time zero so a later exit cannot override an earlier hidden entrance.
    if(manual)for(const effect of effects){effect.pause();effect.currentTime=-1}
    if(onVisible&&effects.length)void Promise.all(effects.map(e=>e.finished)).then(()=>{if(live)publish(step)},()=>{})
    running.push(...effects)
    batches[step.group-1].push(...effects)
    cursor=Math.max(cursor,origin+step.start+step.durationMs+CLICK_GAP)
  }
  let complete!:()=>void
  const finished=new Promise<void>(resolve=>{complete=resolve})
  const timer=manual&&batches.length?undefined:setTimeout(complete,cursor)
  let index=Math.min(resume?.from??0,batches.length)
  function report(playing:boolean){
    const upcoming=steps.find(s=>s.group===index+1)
    const next=upcoming?upcoming.build==='focus'?(upcoming.part===1?'揭晓标注':'展示图表'):animationEffects[upcoming.effect]+(upcoming.part===undefined?'':' · 第 '+(upcoming.part+1)+' 组'):''
    resume?.report({current:index,total:batches.length,next,playing})
  }
  for(let i=0;i<index;i++)for(const effect of batches[i])effect.finish()
  for(const step of steps)if(step.group<=index)completed.add(step)
  publish()
  report(false)
  function next(){
    if(index>=batches.length)return false
    if(index)for(const effect of batches[index-1])effect.finish()
    const batch=batches[index++]
    for(const effect of batch)effect.play()
    const active=index
    report(true)
    void Promise.allSettled(batch.map(a=>a.finished)).then(()=>{
      if(!live||active!==index)return
      report(false)
      if(index===batches.length)complete()
    })
    return true
  }
  return {finished,next,cancel(){
    live=false
    index=batches.length
    clearTimeout(timer)
    for(const a of running)a.cancel()
    complete()
  }}
}

function apply(svg:Element,a:Animation&{part?:number},delay:number):Running[]{
  const nodes=Array.from(svg.querySelectorAll('[data-coach-id="'+a.target+'"]')) as SVGElement[]
  if(!nodes.length)return []
  const duration=Math.round((a.duration??.5)*1000),dir=a.direction??'left'
  // A focus entrance sweeps across the plot once, not once per line segment.
  const sweep=a.build==='focus'&&a.part===0&&a.effect==='wipe'&&dir==='left'
  const boxes=sweep?nodes.map(node=>node.getBoundingClientRect()):[]
  const left=Math.min(...boxes.map(box=>box.left)),right=Math.max(...boxes.map(box=>box.right))
  return nodes.flatMap((node,k)=>{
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
    if(sweep&&right>left){
      const box=boxes[k],offset=(box.left-left)/(right-left)
      const span=Math.min(1-offset,Math.max(.06,box.width/(right-left)))
      node.style.transformBox='fill-box'
      return [node.animate([{clipPath:'inset(0 100% 0 0)',opacity:0},{clipPath:'inset(0)',opacity:1}],
        {duration:duration*span,delay:delay+duration*offset,fill:'both',easing:'ease-out'})]
    }
    node.style.transformBox='fill-box'
    node.style.transformOrigin='center'
    const emphasis={duration,delay,iterations:a.repeat??1,easing:'ease-in-out'}
    if(a.effect==='spin')return [node.animate([{rotate:'0deg'},{rotate:'360deg'}],emphasis)]
    if(a.effect==='pulse')return [node.animate([{scale:'1'},{scale:'1.15'},{scale:'1'}],emphasis)]
    if(a.effect==='blink')return [node.animate([{opacity:1},{opacity:0},{opacity:1}],emphasis)]
    if(a.effect==='appear')return [node.animate([{opacity:0},{opacity:1}],{duration:1,delay,fill:'both'})]
    const exit={duration,delay,iterations:a.repeat??1,fill:'forwards' as const}
    if(a.effect==='disappear')return [node.animate([{opacity:0},{opacity:0}],exit)]
    if(a.effect==='zoomOut')return [node.animate([{scale:'1',opacity:1},{scale:'0',opacity:0}],exit)]
    if(a.effect==='fadeOut')return [node.animate([{opacity:1},{opacity:0}],{duration,delay,iterations:a.repeat??1,fill:'forwards'})]
    if(a.effect==='fade')return [node.animate([{opacity:0},{opacity:1}],{duration,delay,iterations:a.repeat??1,fill:'both'})]
    if(a.effect==='zoom')return [node.animate([{transform:'scale(0)',opacity:0},{transform:'scale(1)',opacity:1}],{duration,delay,iterations:a.repeat??1,fill:'both',easing:'ease-out'})]
    if(a.effect==='wipe'||a.effect==='wipeOut'){
      const inset=dir==='bottom'?'inset(100% 0 0 0)':dir==='top'?'inset(0 0 100% 0)':dir==='left'?'inset(0 100% 0 0)':'inset(0 0 0 100%)'
      if(a.effect==='wipeOut')return [node.animate([{clipPath:'inset(0)'},{clipPath:inset},{clipPath:inset,opacity:0,offset:1}],exit)]
      return [node.animate([{clipPath:inset,opacity:1},{clipPath:'inset(0 0 0 0)',opacity:1}],{duration,delay,iterations:a.repeat??1,fill:'both'})]
    }
    const {width,height}=safeBBox(node)
    const dx=dir==='left'?-(width+40):dir==='right'?width+40:0,dy=dir==='top'?-(height+40):dir==='bottom'?height+40:0
    if(a.effect==='flyOut')return [node.animate([{opacity:1,translate:'0 0'},{opacity:0,translate:dx+'px '+dy+'px'}],exit)]
    return [node.animate([{opacity:0,transform:'translate('+dx+'px,'+dy+'px)'},{opacity:1,transform:'translate(0,0)'}],{duration,delay,iterations:a.repeat??1,fill:'both',easing:'ease-out'})]
  })
}
function safeBBox(node:SVGElement){try{return (node as SVGGraphicsElement).getBBox()}catch{return node.getBoundingClientRect()}}
