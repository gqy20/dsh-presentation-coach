import {units,type Element} from './geometry'
import type {Page} from './model'
import {validColor,validate,type Adjustment} from './element-contract'

export const palettes={
  'cinematic-dark':{background:'0C2022',text:'FCFBF1',secondary:'B9CFCA',accent:'FF946B',highlight:'93E8CE',surface:'183638',divider:'4A5F5E'},
  'paper-light':{background:'F9F5E9',text:'193E34',secondary:'47665D',accent:'A73E20',highlight:'10604A',surface:'E4EEE6',divider:'9BB6AB'}
}
type Colors=Partial<typeof palettes['paper-light']>
export type Paint={palette?:Colors;roles?:Record<string,Pick<Adjustment,'color'|'font'|'size'|'bold'>>}
export function only(value:unknown,keys?:string[]){
  if(!value||typeof value!=='object'||Array.isArray(value)||!Object.keys(value).length||keys&&Object.keys(value).some(k=>!keys.includes(k)))throw Error('样式或变换参数为空或含未知字段')
}
export function checkPaint(paint:Paint){
  only(paint,['palette','roles'])
  if(paint.palette!==undefined){
    only(paint.palette,Object.keys(palettes['paper-light']))
    if(!Object.values(paint.palette).every(validColor))throw Error('请使用六位十六进制颜色')
  }
  if(paint.roles!==undefined){
    only(paint.roles)
    for(const [name,style] of Object.entries(paint.roles)){
      if(!/^[a-z][\w-]{0,79}$/i.test(name))throw Error('请检查角色名称')
      only(style,['color','size','font','bold'])
      validate(style,'roles.'+name)
    }
  }
  return true
}
export function mergePaint(base:Paint|undefined,next:Paint):Paint{
  if(!base)return next
  const roles={...base.roles}
  for(const [name,style] of Object.entries(next.roles??{}))roles[name]={...roles[name],...style}
  return {...(base.palette||next.palette?{palette:{...base.palette,...next.palette}}:{}),...(Object.keys(roles).length?{roles}:{})}
}
export function roleOf(item:Element){
  if(item.kind==='rect'&&item.w===1280&&item.h===720)return 'background'
  const key=item.role??item.id?.match(/-canvas-(.*)/)?.[1]??''
  if(item.kind==='image')return item.role??item.usage??'figure'
  if(key)return key.replace(/-\d+$/,'').replace(/^diagram-v1-.*/,'title')
  if(item.kind==='text')return item.origin?.field??(item.size<20?'caption':'body')
  return item.kind
}
export function token(item:Element,role:string):keyof Colors{
  if(role==='background')return 'background'
  if(role==='contourHighlight')return 'highlight'
  if(/^(bar|flow|edge|message|link|arrow|from|time|action|condition|accent|step|index|number)(-|$)/i.test(role))return 'accent'
  if(/^(summary|to|highlight|eyebrow|result|conclusion)(-|$)/i.test(role)&&item.kind==='text')return 'highlight'
  if(item.kind==='rect'){
    if(item.path||item.arrow||item.shape||role==='rect'&&Math.min(item.w,item.h)>4&&Math.min(item.w,item.h)<=12)return 'accent'
    if(/rule|divider|line/.test(role)||Math.min(item.w,item.h)<=4)return 'divider'
    return 'surface'
  }
  if(/^(secondary|detail|subtitle|caption|source|footer|note|meta|page)(-|$)/i.test(role))return 'secondary'
  return 'text'
}
// Work on newly composed geometry. Native canvas items, media and diagram source stay editable.
export function paintItems(page:Page,global:Paint|undefined,items:Element[],aliases:Map<string,string>,errors:string[]){
  if(!global&&!page.paint)return
  const {palette:p,roles}=page.paint?mergePaint(global,page.paint):global!
  const locked=new Set(page.canvas?.items.filter(n=>n.locked).map(n=>n.kind+'-canvas-'+n.id))
  const manual=new Map(Object.entries(page.adjustments??{}).map(([id,v])=>[aliases.get(id)??id,v]))
  for(const item of items){
    if(locked.has(item.id!)||item.kind==='image'||item.kind==='chart')continue
    if(item.kind==='table'){
      if(p?.divider)item.line=p.divider
      if(p?.text)item.cells=item.cells.map(row=>row.map(cell=>({...cell,color:p.text!,runs:cell.runs?.map(line=>line?.map(run=>({...run,color:p.text})))})))
      continue
    }
    const role=roleOf(item),override=manual.get(item.id!)
    const style=roles&&Object.hasOwn(roles,role)?roles[role]:undefined
    const color=override?.color??style?.color??p?.[token(item,role)]
    if(color)item.color=color
    if(item.kind==='rect'){
      if(item.stroke&&p?.divider)item.stroke=p.divider
      if(item.gradient&&p?.background)item.gradient={...item.gradient,to:p.background}
      continue
    }
    const font=override?.font??style?.font,size=override?.size??style?.size,bold=override?.bold??style?.bold
    if(font)item.font=font
    if(bold!==undefined)item.bold=bold
    if(size!==undefined){
      item.size=size
      if(!override?.h&&!item.id?.startsWith('text-canvas-'))item.h=size*1.32
      if(size>item.h||item.y+item.h>721||units(item.value)*size>item.w+size)errors.push('角色字号超出文字框 · '+role)
    }
    if(item.runs)item.runs=item.runs.map(run=>({...run,...(color&&{color}),...(font&&{font}),...(size&&{size}),...(bold!==undefined&&{bold})}))
  }
}
