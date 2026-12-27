import type {Element} from './geometry'
import type {Deck,Page} from './model'
import {assetPath} from './media'
import {recipeItems,validateRecipe,type Recipe} from './recipes'
import {validateRoute} from './route'
import {diagramOf,type Diagram,type DiagramInput} from './diagram-native'
import {diagramItems} from './diagram-layout'
import type {Design} from './design'
import {checkConsistency,consistencySpec} from './consistency-spec'
import {parseMermaid} from './diagram-import'

// Canvas items use the same CSS pixel coordinates as the template painters.
// Only references are persisted, never decoded images or executable markup.
type Placement={id:string;x:number;y:number;w:number;h:number;role?:string;locked?:boolean;group?:string}
type Text={kind:'text';text:string;size:number;color:string;font?:string;bold?:boolean;align?:'left'|'center'|'right';tracking?:number}
type Image={kind:'image';ref:string;fit?:'cover'|'contain';focusX?:number;focusY?:number}
type Shape=Pick<Extract<Element,{kind:'rect'}>,'kind'|'color'|'radius'|'stroke'|'shape'|'gradient'|'opacity'|'arrow'|'vertical'|'route'>
export type CanvasItem=Placement&(Text|Image|Shape)
export type Canvas={mode:'free'|'overlay';background?:string;items:CanvasItem[];diagram?:Diagram}
export type CanvasInput=Canvas|(Pick<Canvas,'mode'|'background'>&({recipe:Recipe}|{diagram:DiagramInput}|{mermaid:string}))
export const canvasId=(item:CanvasItem)=>item.kind+'-canvas-'+item.id
const base=['id','kind','x','y','w','h','locked','group','role']
const fields={text:['text','size','color','font','bold','align','tracking'],image:['ref','fit','focusX','focusY'],rect:['color','radius','stroke','shape','gradient','opacity','arrow','vertical','route']}
const token=(v:unknown)=>typeof v==='string'&&/^[\w-]{1,80}$/.test(v)
const hex=(v:unknown)=>typeof v==='string'&&/^[\da-f]{6}$/i.test(v)
export const validCanvasFont=(v:unknown)=>typeof v==='string'&&/^[-\p{L}\p{N} ._]{1,80}$/u.test(v)&&!!v.trim()
export const textAlignments=['left','center','right'] as const
const range=(v:unknown,min=0,max=1)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
function keys(value:unknown,allowed:string[]){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))throw Error('画布含未知字段或无效对象')
}
function check(item:CanvasItem){
  if(!item||typeof item.kind!=='string'||!Object.hasOwn(fields,item.kind))throw Error('画布仅支持 text、rect、image')
  keys(item,[...base,...fields[item.kind]])
  if(!token(item.id)||item.group!==undefined&&!token(item.group)||item.role!==undefined&&!token(item.role)||item.locked!==undefined&&typeof item.locked!=='boolean')throw Error('画布编号、角色、分组或锁定无效')
  if(!range(item.x,0,1280)||!range(item.y,0,720)||!range(item.w,1,1280)||!range(item.h,1,720)||item.x+item.w>1280.01||item.y+item.h>720.01)throw Error('元素超出画布 · '+item.id)
  if(item.kind!=='image'&&!hex(item.color))throw Error('画布颜色须为六位十六进制')
  switch(item.kind){
    case 'text':
      if(typeof item.text!=='string'||!item.text.trim()||item.text.length>4000||/[\x00-\x09\x0b-\x1f]/.test(item.text)||!range(item.size,6,300)||
        item.font!==undefined&&!validCanvasFont(item.font)||
        item.align!==undefined&&!textAlignments.includes(item.align)||item.bold!==undefined&&typeof item.bold!=='boolean'||
        item.tracking!==undefined&&!range(item.tracking,-5,40))throw Error('画布文字或字体格式无效 · '+item.id)
      break
    case 'image':
      if(typeof item.ref!=='string'||!item.ref||item.ref.length>512||assetPath('',item.ref)!==item.ref||!/\.(png|gif|jpe?g|svg)$/i.test(item.ref)||
        item.fit!==undefined&&!['cover','contain'].includes(item.fit)||item.focusX!==undefined&&!range(item.focusX)||item.focusY!==undefined&&!range(item.focusY))throw Error('画布图片引用或裁剪参数无效 · '+item.id)
      break
    case 'rect':{
      const {gradient,opacity,shape,arrow,radius,vertical,stroke}=item
      if(item.route!==undefined){
        validateRoute(item.route)
        if([gradient,shape,arrow,radius,vertical,stroke].some(v=>v!==undefined))throw Error('路径不可与其他图形属性混用')
      }
      if(gradient!==undefined){
        keys(gradient,['to','fromOpacity','toOpacity'])
        if(!hex(gradient.to)||!range(gradient.fromOpacity)||!range(gradient.toOpacity))throw Error('画布渐变无效')
      }
      if(stroke!==undefined&&!hex(stroke)||radius!==undefined&&!range(radius,0,640)||opacity!==undefined&&!range(opacity)||
        shape!==undefined&&!['circle','square','diamond','dash'].includes(shape)||vertical!==undefined&&(typeof vertical!=='boolean'||!arrow)||
        arrow!==undefined&&(!['left','right','both'].includes(arrow)||gradient||shape||radius||stroke))throw Error('画布图形属性无效 · '+item.id)
    }
  }
}
export function canvasOf(value:unknown,palette?:Diagram['palette'],design?:Design):Canvas{
  keys(value,['mode','background','items','recipe','diagram','mermaid'])
  const input=value as CanvasInput
  if(!['free','overlay'].includes(input.mode)||input.background!==undefined&&!hex(input.background))throw Error('画布模式或背景无效')
  if(Number('items' in input||'diagram' in input)+Number('recipe' in input)+Number('mermaid' in input)!==1)throw Error('画布请选择 items、recipe、diagram 或 mermaid 其中一项')
  const diagram='mermaid' in input?diagramOf(parseMermaid(input.mermaid)):'diagram' in input?diagramOf(input.diagram):undefined
  if(diagram&&palette&&!diagram.theme)diagram.palette={...palette,...diagram.palette}
  if(diagram&&input.background&&input.background!==(diagram.palette?.background??(diagram.theme==='light'?'FAFAF7':'0C2022')))diagram.palette={...diagram.palette,background:input.background}
  if(diagram&&input.mode!=='free')throw Error('语义图解请使用自由画布')
  // Existing diagrams were stored with expanded items but without a layout
  // snapshot. Reproduce their original geometry until an explicit reformat.
  const legacy=!!diagram&&!diagram.consistency&&'items' in input
  if(diagram&&!legacy){
    diagram.consistency={...consistencySpec(design),...diagram.consistency}
    checkConsistency(diagram.consistency)
  }
  // Expand recipes before collecting references and storing the project. The
  // saved page stays editable even if a later release changes a recipe.
  const source=diagram?diagramItems(diagram,legacy):'items' in input?input.items:'recipe' in input?recipeItems(validateRecipe(input.recipe)):[]
  if(!Array.isArray(source)||source.length>512||!source.length&&input.mode==='free')throw Error('自由画布至少需要一项，每页最多 512 项')
  const ids=new Set<string>(),items:CanvasItem[]=[]
  function add(item:CanvasItem){
    if(ids.has(item.id)||!token(item.id)||items.length>=512)throw Error('画布元素编号重复、过长或数量超限')
    ids.add(item.id);items.push(item)
  }
  for(const item of source){
    check(item)
    if(item.kind==='text'&&item.text.includes('\n')){
      const rows=item.text.split('\n'),h=item.h/rows.length
      if(h<item.size)throw Error('画布多行文字高度不足 · '+item.id)
      rows.forEach((text,i)=>{if(text.trim())add({...item,text,id:i?item.id+'-line-'+(i+1):item.id,y:item.y+h*i,h})})
    }else add(item)
  }
  const background=input.background??(diagram&&(diagram.palette?.background??(diagram.theme==='light'?'FAFAF7':'0C2022')))
  return {mode:input.mode,...(background&&{background}),...(diagram&&{diagram}),items}
}
export function imageRefs(canvas?:Canvas){
  return canvas?.items.flatMap(item=>item.kind==='image'?[item.ref]:[])??[]
}
export function canvasRefs(value:unknown){return value==null?[]:imageRefs(canvasOf(value))}

export function drawCanvas(canvas:Canvas,assets:Deck['assets'],items:Element[],errors:string[],adjustments?:Page['adjustments']){
  for(const source of canvas.items){
    const style=adjustments?.[canvasId(source)]
    const node=style?{...source,...style}:source
    if(style){
      try{check(node)}catch{errors.push('画布调整无效 · '+source.id);continue}
    }
    const {x,y,w,h,role}=node,box={x,y,w,h,id:canvasId(node),role}
    if(node.kind==='text'){
      const {size,color,bold=false,font,align,tracking}=node
      items.push({...box,kind:'text',value:node.text,size,color,bold,font,tracking,align:align==='left'?undefined:align})
    }else if(node.kind==='rect'){
      const {group,locked,...shape}=node
      items.push({...shape,...box})
    }else{
      const pic=assets?.[node.ref]
      if(!pic?.data.startsWith('data:image/')||!Number.isFinite(pic.ratio)||pic.ratio<=0){errors.push('缺少画布图片 · '+node.ref);continue}
      const image:Element={...box,kind:'image',asset:node.ref,data:pic.data,usage:role==='background'?'background':'figure'}
      const focusX=node.focusX??.5,focusY=node.focusY??.5
      if(node.fit==='contain'){
        image.w=Math.min(w,h*pic.ratio);image.h=image.w/pic.ratio
        image.x+=(w-image.w)*focusX;image.y+=(h-image.h)*focusY
      }else{
        const size=Math.min(1,w/h/pic.ratio),sizeY=Math.min(1,pic.ratio*h/w)
        if(size<1||sizeY<1)image.crop={x:(1-size)*focusX,y:(1-sizeY)*focusY,size,sizeY}
      }
      items.push(image)
    }
  }
}
