import type {Access,Batch} from './batch'
import type {Deck} from './model'
import {layout} from './layout'
import {applyElements,checkBox} from './elements'
import {canvasId} from './canvas'
import {checkPaint,mergePaint,only,palettes,roleOf,token,type Paint} from './semantic'
import {CoachError,pageIssue,validation,type Detail} from '../issues'
import {operationLabels,type DesignOperation} from './design-operations'
import {designPass} from './design-pass'
import {referencePass,type ReferenceMode} from './reference-pass'

type Selection={pages?:'all'|number[]}
export type Restyle=Selection&{reference?:number;mode?:ReferenceMode;operation?:DesignOperation;focus?:string;palette?:keyof typeof palettes|Paint['palette'];roles?:Paint['roles'];preserveImages?:true;preserveLayout?:true}
const positions=['left','right','top','bottom','center','middle'] as const
type Position=typeof positions[number]
type Move={id?:string;group?:string;role?:string;ordinal?:number;scale?:number;anchor?:Position;align?:Position;dx?:number;dy?:number}
export type Transform=Selection&{items:Move[]}
function resolve({palette,roles}:Restyle):Paint{
  if(typeof palette==='string'&&!Object.hasOwn(palettes,palette))throw Error('未知调色板')
  return {...(palette!==undefined&&{palette:typeof palette==='string'?palettes[palette]:palette}),...(roles!==undefined&&{roles})}
}
export function validateStyle(input:Batch,access:Access,total:number){
  const {restyle,transform}=input
  if(restyle?.reference!==undefined){
    only(restyle,['pages','reference','mode'])
    const {reference,mode='both',pages}=restyle
    if(!Number.isInteger(reference)||reference<1||reference>total)throw new CoachError('INVALID_PAGES','请指定有效样页页码')
    if(!access.numbers.includes(reference))throw new CoachError('SCOPE_DENIED','样页未授权')
    if(!Array.isArray(pages)||pages.includes(reference))throw new CoachError('INVALID_PAGES','请指定不含样页的目标页码数组')
    if(!['style','layout','both'].includes(mode))throw Error('样页模式须为 style、layout 或 both')
  }else if(restyle!==undefined){
    only(restyle,['pages','palette','roles','preserveImages','preserveLayout','operation','focus'])
    if([restyle.preserveImages,restyle.preserveLayout].some(v=>v!==undefined&&v!==true))throw Error('换色保留图片和布局')
    if(restyle.operation!==undefined){
      const {operation,focus,pages}=restyle
      if(typeof operation!=='string'||!Object.hasOwn(operationLabels,operation))throw Error('未知设计操作')
      if(pages===undefined||restyle.palette!==undefined||restyle.roles!==undefined)throw Error('设计操作请指定 pages 并与换色、角色样式分开提交')
      if(focus!==undefined&&(operation!=='bolder'||!Array.isArray(pages)||pages.length!==1||typeof focus!=='string'||!focus.trim()))throw Error('focus 仅用于强化单页的文字元素')
    }else{
      if(restyle.focus!==undefined)throw Error('focus 需配合 bolder')
      checkPaint(resolve(restyle))
    }
  }else{
    only(transform,['pages','items'])
    const items=transform!.items
    if(!Array.isArray(items)||!items.length||items.length>128)throw Error('请提供 1–128 项变换')
    for(const move of items){
      only(move,['id','role','group','ordinal','scale','anchor','align','dx','dy'])
      const target=[move.id,move.role,move.group].filter(v=>v!==undefined)
      if(target.length!==1||typeof target[0]!=='string'||!target[0].trim()||move.ordinal!==undefined&&(!move.role||!Number.isInteger(move.ordinal)||move.ordinal<1))throw Error('请选择 id、group 或 role 之一，role 可附从 1 开始的 ordinal')
      if([move.anchor,move.align].some(v=>v!==undefined&&!positions.includes(v))||[move.dx,move.dy,move.scale].some(v=>v!==undefined&&!Number.isFinite(v))||move.scale!==undefined&&move.scale<=0||!move.dx&&!move.dy&&!move.align&&(move.scale??1)===1)throw Error('请检查缩放、对齐和位移，变换不能为空')
    }
  }
  const {pages=access.numbers}=(restyle??transform)!
  if(pages==='all'){
    if(access.scope!=='all'||access.numbers.length!==total)throw new CoachError('SCOPE_DENIED','需要整份项目授权')
  }else{
    if(!Array.isArray(pages)||!pages.length||new Set(pages).size!==pages.length||pages.some(n=>!Number.isInteger(n)||n<1||n>total))throw new CoachError('INVALID_PAGES','请提供不重复的有效页码')
    if(pages.some(n=>!access.numbers.includes(n)))throw new CoachError('SCOPE_DENIED','页面未授权')
  }
}
function transformPage(deck:Deck,index:number,move:Move){
  const page=deck.pages[index],items=layout(deck,index).items
  const nodes=new Map(page.canvas?.items.map(n=>[canvasId(n),n]))
  const candidates=items.slice(1).filter(item=>{
    const node=nodes.get(item.id!)
    if(move.id)return item.id===move.id||node?.id===move.id
    if(move.group)return node?.group===move.group
    return item.role===move.role||roleOf(item)===move.role
  })
  const match=move.ordinal?candidates.slice(move.ordinal-1,move.ordinal):candidates
  if(!match.length)throw Error('没有匹配的元素，请核对 id、角色或分组')
  const groups=new Set(match.map(i=>nodes.get(i.id!)?.group).filter(Boolean))
  const selected=items.filter(i=>match.includes(i)||groups.has(nodes.get(i.id!)?.group))
  const x=Math.min(...selected.map(i=>i.x)),y=Math.min(...selected.map(i=>i.y))
  const w=Math.max(...selected.map(i=>i.x+i.w))-x,h=Math.max(...selected.map(i=>i.y+i.h))-y
  const {scale=1,anchor,align,dx=0,dy=0}=move
  const left=align==='left'?0:align==='right'?1280-w*scale:align==='center'?(1280-w*scale)/2:x+w*(1-scale)*(anchor==='left'?0:anchor==='right'?1:.5)
  const top=align==='top'?0:align==='bottom'?720-h*scale:align==='middle'?(720-h*scale)/2:y+h*(1-scale)*(anchor==='top'?0:anchor==='bottom'?1:.5)
  const patches=selected.map(i=>{
    const box={x:left+(i.x-x)*scale+dx,y:top+(i.y-y)*scale+dy,w:i.w*scale,h:i.h*scale}
    checkBox(box)
    const node=nodes.get(i.id!)
    // Contained images have already been fitted by drawCanvas. Preserve the visible box on translation.
    const resize=scale!==1||node?.kind==='image'&&node.fit==='contain'
    return {id:i.id,x:box.x,y:box.y,...(resize&&{w:box.w,h:box.h,...(i.kind==='text'&&{size:i.size*scale})})}
  })
  return applyElements(page,items,patches,{},true)
}
function restyled(deck:Deck,index:number,paint:Paint,global:boolean){
  const page=deck.pages[index]
  const next={...page}
  // Old batch colors live in adjustments. Release only fields explicitly targeted by this operation.
  if(page.adjustments){
    const locked=new Set(page.canvas?.items.filter(n=>n.locked).map(canvasId))
    const adjustments={...page.adjustments},sheet=layout(deck,index)
    const targets=new Map(sheet.items.map(item=>[item.id,item]))
    for(const [id,local] of Object.entries(adjustments)){
      const item=targets.get(sheet.adjustments.aliases.get(id)??id)
      if(!item||locked.has(id))continue
      const role=roleOf(item),remaining={...local}
      const style=paint.roles?.[role]
      if(paint.palette?.[token(item,role)])delete remaining.color
      if(style)for(const key of Object.keys(style) as (keyof typeof style)[])delete remaining[key]
      if(Object.keys(remaining).length)adjustments[id]=remaining
      else delete adjustments[id]
    }
    if(Object.keys(adjustments).length)next.adjustments=adjustments
    else delete next.adjustments
  }
  if(global){
    if(page.paint){
      const retained=withoutTargets(page.paint,paint)
      if(Object.keys(retained).length)next.paint=retained
      else delete next.paint
    }
  }else next.paint=mergePaint(page.paint,paint)
  return next
}
function withoutTargets(old:Paint,paint:Paint):Paint{
  const palette={...old.palette},roles={...old.roles}
  for(const key of Object.keys(paint.palette??{}) as (keyof typeof palette)[])delete palette[key]
  for(const [role,style] of Object.entries(roles)){
    const remaining={...style}
    for(const key of Object.keys(paint.roles?.[role]??{}) as (keyof typeof remaining)[])delete remaining[key]
    if(Object.keys(remaining).length)roles[role]=remaining
    else delete roles[role]
  }
  return {...(Object.keys(palette).length&&{palette}),...(Object.keys(roles).length&&{roles})}
}
export function applyStyle(deck:Deck,{restyle,transform}:Batch,access:Access){
  const selection=(restyle??transform)!.pages,global=selection==='all'||selection===undefined&&access.scope==='all'
  const changed=selection==='all'||selection===undefined?access.numbers:selection
  const next={...deck,pages:deck.pages.slice()},issues:Detail[]=[]
  const reuse=restyle?.reference!==undefined?referencePass(deck,restyle.reference-1,restyle.mode):undefined
  const paint=restyle&&!restyle.operation&&!reuse&&resolve(restyle)
  if(global&&paint){
    const visual=deck.design?.visual
    const {surface,divider,...colors}=paint.palette??{}
    next.design={...deck.design,visual:{...visual,...(Object.keys(colors).length&&{palette:{...visual?.palette,...colors}}),paint:mergePaint(visual?.paint,paint)}}
  }
  for(const number of changed){
    try{
      const i=number-1
      if(reuse)next.pages[i]=reuse(i)
      else if(restyle?.operation)next.pages[i]=designPass(deck,i,restyle.operation,restyle.focus)
      else if(paint)next.pages[i]=restyled(deck,i,paint,global)
      else for(const move of transform!.items)next.pages[i]=transformPage(next,i,move)
    }catch(error){issues.push(pageIssue(error,number))}
  }
  validation(issues)
  if(!restyle?.operation&&!reuse)return {deck:next,changed}
  const modified=changed.filter(n=>next.pages[n-1]!==deck.pages[n-1])
  if(reuse&&!modified.length)throw Error('没有可安全复用的差异，请核对样页、元素角色和锁定状态')
  if(!modified.length)throw Error('没有可安全调整的元素或已符合目标。请看单页评审，核对背景、锁定状态和文字角色。')
  return {deck:next,changed:modified}
}
