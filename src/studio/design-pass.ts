import {storyMotion} from './story-motion'
import {systemFor} from './systems'
import type {Element} from './geometry'
import type {Deck} from './model'
import {layout} from './layout'
import {roleOf,token} from './semantic'
import {canvasId} from './canvas'
import type {DesignOperation} from './design-operations'
import {applyElements,type ElementPatch} from './elements'

const channels=(hex:string)=>[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16))
function luminance(color:string){
  const [r,g,b]=channels(color).map(n=>n<=10.31475?n/3294.6:((n/255+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b
}
function contrast(a:string,b:string){
  const x=luminance(a),y=luminance(b)
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)
}
function mix(a:string,b:string,t:number){
  const target=channels(b)
  return channels(a).map((v,i)=>Math.round(v+(target[i]-v)*t).toString(16).padStart(2,'0')).join('').toUpperCase()
}
// Only act on an unambiguous solid backdrop. A photo, gradient or partial
// intersection needs a visual decision on the rendered page.
function backdrop(items:Element[],at:number){
  const box=items[at]
  for(let j=at-1;j>=0;j--){
    const layer=items[j]
    if(layer.x>=box.x+box.w||layer.y>=box.y+box.h||layer.x+layer.w<=box.x||layer.y+layer.h<=box.y)continue
    if(layer.kind!=='rect'||layer.shape||layer.route||layer.gradient||layer.path||layer.arrow||layer.radius||layer.stroke||(layer.opacity??1)!==1)return
    if(layer.x<=box.x&&layer.y<=box.y&&layer.x+layer.w>=box.x+box.w&&layer.y+layer.h>=box.y+box.h)return layer.color
    return
  }
}
function raise(ink:string,bg:string,min:number){
  if(contrast(ink,bg)>=min)return ink
  const end=contrast('FFFFFF',bg)>contrast('000000',bg)?'FFFFFF':'000000'
  for(let i=1;i<=100;i++){
    const candidate=mix(ink,end,i/100)
    if(contrast(candidate,bg)>=min)return candidate
  }
  return end
}
function soften(ink:string,bg:string,limit:number){
  if(contrast(ink,bg)<=limit)return ink
  for(let i=1;i<=100;i++){
    const candidate=mix(ink,bg,i/100)
    if(contrast(candidate,bg)<=limit)return candidate
  }
  return ink
}
export function designPass(deck:Deck,index:number,operation:DesignOperation,focus?:string){
  const page=deck.pages[index],sheet=layout(deck,index),items=sheet.items
  if(operation==='narrate')return storyMotion(page,items,systemFor(deck.design?.visual)?.seconds)
  if(operation==='repair'){
    // Re-layout each candidate. Keep improvements only when they do not add
    // errors or new findings, and never touch source values or speaker notes.
    let candidate=page,current=sheet
    function attempt(next:typeof page){
      if(next===candidate)return
      const checked=layout({...deck,pages:deck.pages.map((p,i)=>i===index?next:p)},index)
      if(checked.errors.length||checked.findings.length>=current.findings.length)return
      if(checked.findings.some(f=>!current.findings.some(old=>old.code===f.code&&old.element===f.element)))return
      candidate=next
      current=checked
    }
    if(!current.findings.length)return page
    attempt(designPass(deck,index,'polish'))
    if(current.findings.some(f=>f.code==='CHART_PRECISION')&&candidate.chart?.digits!==undefined){
      const {digits,...chart}=candidate.chart
      attempt({...candidate,chart})
    }
    if(current.findings.some(f=>f.code==='CHART_LABEL_OVERLAP'||f.code==='CHART_TEXT_SMALL')){
      attempt({...candidate,chart:{...candidate.chart,labelPos:'none'}})
    }
    return candidate
  }
  const locked=new Set(page.canvas?.items.filter(n=>n.locked).map(canvasId))
  const legacy=new Set([...sheet.adjustments.aliases].filter(([alias])=>page.adjustments?.[alias]).map(([,id])=>id))
  const patches:ElementPatch[]=[]
  const focal=focus&&items.find(item=>item.id===focus)
  if(focus&&(!focal||focal.kind!=='text'||locked.has(focus)))throw Error('重点需指定当前页未锁定的文字元素 ID')
  for(const [i,item] of items.entries()){
    const id=item.id
    if(!i||!id||locked.has(id)||legacy.has(id)||focus&&id!==focus)continue
    if(item.kind!=='text'&&item.kind!=='rect')continue
    const role=roleOf(item),bg=backdrop(items,i)
    if(!bg)continue
    if(item.kind==='rect'){
      if(operation!=='quieter'&&operation!=='distill')continue
      if(item.arrow||item.path||item.route||item.shape||item.gradient||item.stroke)continue
      const trim=/^(rule|divider|decor|decoration|ornament)$/.test(role)
      const marker=!page.canvas&&page.layout==='points'&&item.x===68&&item.y===59&&item.w===9&&item.h===50
      if(!trim&&!marker)continue
      if(items.slice(i+1).some(n=>n.x<item.x+item.w&&n.y<item.y+item.h&&n.x+n.w>item.x&&n.y+n.h>item.y))continue
      const color=soften(item.color,bg,operation==='distill'?1.25:1.8)
      if(color!==item.color)patches.push({id,color})
      continue
    }
    if(!item.value.trim()||item.runs?.some(r=>r.color&&r.color!==item.color||r.bold!==undefined&&r.bold!==!!item.bold))continue
    const secondary=token(item,role)==='secondary'||role==='pageNumber'||role==='detail'||(!page.canvas&&item.y>=640&&item.size<=20)
    const primary=!!focus||['title','heading','summary','conclusion','result'].includes(role)||item.origin?.field==='title'
    const style:ElementPatch={id}
    let color=item.color
    if(operation==='polish')color=raise(color,bg,item.size>=(item.bold?18.67:24)?3:4.5)
    else if(operation==='bolder'&&primary){
      color=raise(color,bg,10)
      if(!item.bold)style.bold=true
    }else if((operation==='quieter'||operation==='distill')&&secondary&&!primary){
      if(item.bold)style.bold=false
      color=operation==='distill'?raise(bg,bg,5):raise(soften(color,bg,6),bg,4.5)
    }
    if(color.toUpperCase()!==item.color.toUpperCase())style.color=color
    if(style.color||style.bold!==undefined)patches.push(style)
  }
  if(!patches.length)return page
  if(patches.length>128)throw Error('本页需要修改的元素超过 128 项，请分组调整')
  return applyElements(page,items,patches,{})
}
