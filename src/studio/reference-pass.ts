import {layout,type Sheet} from './layout'
import {typography,type Element} from './geometry'
import {ink} from './visual-review'
import {canvasId} from './canvas'
import {applyElements,type ElementPatch} from './elements'
import {axes,validCanvasFont} from './element-contract'
import type {Deck} from './model'

export type ReferenceMode='style'|'layout'|'both'
type Text=Extract<Element,{kind:'text'}>
function mixed(t:Text){
  return t.runs?.some(r=>r.color&&r.color!==t.color||r.size&&r.size!==t.size||r.font&&r.font!==t.font||r.bold!==undefined&&r.bold!==!!t.bold)
}
function appearance(t:Text){
  return [t.font??typography.font,t.size,t.bold,t.color,t.align??'left'].join('|')
}
// Use the resolved element roles. Never infer a correspondence from text,
// a picture's bytes, or the position of an unrelated item in the layer stack.
function slots(sheet:Sheet){
  const result=new Map<string,Element[]>()
  for(const [index,item] of sheet.items.entries()){
    if(!item.id||item.tex||item.kind==='table'||item.kind==='chart')continue
    if(item.kind==='rect'&&(item.path||item.arrow||item.route||item.gradient||item.stroke||item.shape||item.opacity!==undefined))continue
    if(item.kind==='image'&&['background','logo','icon'].includes(item.usage??''))continue
    let role=item.role
    if(index===0&&item.kind==='rect')role=':paper'
    else if(!role&&item.id.startsWith(item.kind+'-canvas-'))role=item.id.slice((item.kind+'-canvas-').length)
    else if(!role&&item.kind==='text')role=item.origin?.field
    else if(!role&&item.kind==='image')role=item.usage??(item.asset==='picture'?'figure':undefined)
    if(!role)continue
    const key=item.kind+':'+role
    const list=result.get(key)??[]
    list.push(item);result.set(key,list)
  }
  return result
}
function transfer(src:Element,dst:Element,style:boolean,move:boolean){
  const change:ElementPatch={}
  if(move){
    let box:Pick<Element,'x'|'y'|'w'|'h'>=src
    if(dst.kind==='image'){
      // Fit the target's visible crop into the sample frame without stretching it.
      const ratio=dst.w/dst.h,w=Math.min(src.w,src.h*ratio),h=Math.min(src.h,src.w/ratio)
      box={x:src.x+(src.w-w)/2,y:src.y+(src.h-h)/2,w,h}
    }
    for(const k of axes)if(Math.abs(box[k]-dst[k])>.001)change[k]=box[k]
    if(dst.kind==='image'&&Object.keys(change).length)Object.assign(change,{x:box.x,y:box.y,w:box.w,h:box.h})
  }
  if(style&&src.kind==='rect'&&dst.kind==='rect'&&src.color!==dst.color)change.color=src.color
  if(src.kind==='text'&&dst.kind==='text'){
    if(style&&!mixed(src)&&!mixed(dst)){
      const font=src.font??typography.font
      if(font!==(dst.font??typography.font)&&validCanvasFont(font))change.font=font
      if(src.color!==dst.color)change.color=src.color
      if(src.bold!==dst.bold)change.bold=src.bold
      if(src.align!==dst.align)change.align=src.align??'left'
      if(src.size!==dst.size&&src.size>=8&&src.size<=180){
        change.size=src.size
        // compose() otherwise derives a new height from a size adjustment.
        change.h??=dst.h
      }
    }
  }
  if(Object.keys(change).length)return {id:dst.id,...change}
}
const risks=new Set(['TEXT_INTERSECTION','TEXT_WIDE','TEXT_OCCLUDED','TEXT_PARTLY_OCCLUDED','LOW_CONTRAST','OUTSIDE_PAGE','ARROW_OVER_TEXT','CHECK_IMAGE_ALPHA'])
// The standard layout audit only compares annotated text. Also check canvas
// IDs without roles and template counters when moving or resizing nearby text.
function collisions(sheet:Sheet,touched:Set<string|undefined>){
  const boxes=sheet.items.flatMap(i=>i.kind==='text'&&i.value.trim()?[{id:i.id,...ink(i)}]:[])
  const pairs=new Set<string>()
  for(const a of boxes)if(touched.has(a.id))for(const b of boxes){
    if(a!==b&&Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>4&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>3)
      pairs.add(a.id+' '+b.id)
  }
  return pairs
}
function verify(before:Sheet,after:Sheet,patches:ElementPatch[]){
  if(after.errors.length)throw Error(after.errors[0])
  const touched=new Set(patches.map(p=>p.id))
  if(after.items.some(i=>i.kind==='text'&&touched.has(i.id)&&(ink(i).w>i.w+2||i.size>i.h)))throw Error('套用样页后文字溢出，请增加文字框或换用其他样页')
  const existing=collisions(before,touched)
  for(const pair of collisions(after,touched))if(!existing.has(pair))throw Error('套用样页后文字重叠 · '+pair)
  const issue=after.findings.find(f=>risks.has(f.code)&&!before.findings.some(old=>old.element===f.element&&old.code===f.code&&old.actual===f.actual))
  if(issue)throw Error('套用样页后存在风险 · '+issue.fix)
}
export function referencePass(deck:Deck,index:number,mode:ReferenceMode='both'){
  const source=deck.pages[index],sample=layout(deck,index)
  if(source.canvas?.diagram||source.clip||sample.mathPending||sample.errors.length)throw Error('样页含联动图解、音视频或排版未完成，请选择其他样页')
  const reference=slots(sample)
  return (target:number)=>{
    const page=deck.pages[target]
    if(page.canvas?.diagram||page.clip)return page
    const sheet=layout(deck,target)
    if(sheet.mathPending)throw Error('请等待公式排版完成')
    const nodes=new Map(page.canvas?.items.map(n=>[canvasId(n),n]))
    const aliases=new Set([...sheet.adjustments.aliases].filter(([key])=>page.adjustments?.[key]).map(([,id])=>id))
    const patches:ElementPatch[]=[]
    let matched=false
    for(const [key,items] of slots(sheet)){
      const refs=reference.get(key)
      if(!refs)continue
      const same=refs.length===items.length
      if(!same&&(mode==='layout'||refs[0].kind!=='text'||new Set(refs.map(i=>i.kind==='text'&&!mixed(i)&&appearance(i))).size!==1))continue
      for(const [ordinal,dst] of items.entries()){
        const node=nodes.get(dst.id!)
        if(node?.locked||aliases.has(dst.id!))continue
        const src=refs[same?ordinal:0]
        const move=mode!=='style'&&same&&!node?.group&&key!=='rect::paper'
        const patch=transfer(src,dst,mode!=='layout',move)
        if(key!=='rect::paper')matched=true
        if(patch)patches.push(patch)
      }
    }
    if(!matched||!patches.length)return page
    const next=applyElements(page,sheet.items,patches,{})
    const pages=deck.pages.slice();pages[target]=next
    verify(sheet,layout({...deck,pages},target),patches)
    return next
  }
}
