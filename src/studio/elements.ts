import type {Deck,Page,Picture} from './model'
import {units,type Element} from './geometry'
import {vector,vectorPrefix,sourceOf,type NodeEdit} from './vectors'
import {canvasOf,canvasId,textAlignments,validCanvasFont,type CanvasItem} from './canvas'
import {CoachError} from '../issues'
import {editLinked} from './diagram-edit'

export type Box={x:number;y:number;w:number;h:number}
export type Adjustment=Partial<Box>&{color?:string;size?:number;bold?:boolean;font?:string;align?:typeof textAlignments[number]}
export type Placement={id:string;ref:string}&Box
export type ElementPatch=Adjustment&{id?:string;role?:string;ordinal?:number;reset?:boolean;svg?:string;nodeEdit?:NodeEdit;replace?:string;start?:number;end?:number;layer?:'front'|'back'|'forward'|'backward';locked?:boolean;group?:string|null}
export type Reference={key?:string;number:number;box:Box;elements:ReturnType<typeof describe>[];label:string;shot?:string;excerpt?:string;start?:number;end?:number;node?:number}
export function bounds({x,y,w,h}:Box){return {x,y,w,h}}
export function intersects(left:Box,right:Box){
  return left.x<right.x+right.w&&left.y<right.y+right.h&&left.x+left.w>right.x&&left.y+left.h>right.y
}
export function checkBox(box:Box){
  if(!Object.values(bounds(box)).every(Number.isFinite)||box.x<0||box.y<0||box.w<1||box.h<1||box.x+box.w>1280.01||box.y+box.h>720.01)throw Error('选区或元素超出画布')
}
const styleFields=['x','y','w','h','color','bold','size','font','align']
function invalid(field:string,reason:string,allowed?:readonly (string|number)[],actual?:number):never{
  throw new CoachError('INVALID_ELEMENT_FIELD',field+' '+reason,{field,allowed,actual})
}
function validate(style:Adjustment,path:string){
  if(!style||Array.isArray(style)||typeof style!=='object')invalid(path,'应为样式对象')
  for(const key of Object.keys(style))if(!styleFields.includes(key))
    invalid(path+'.'+key.slice(0,48),'为未知字段，可用样式为 '+styleFields.join('、'),styleFields)
  for(const field of ['x','y','w','h','size'] as const){
    const value=style[field]
    if(value===undefined)continue
    const min=field==='size'?8:field==='w'||field==='h'?1:0
    const max=field==='size'?180:field==='y'||field==='h'?720:1280
    if(!Number.isFinite(value)||value<min||value>max)invalid(path+'.'+field,`应为 ${min}–${max} 的数值`,[min,max],Number.isFinite(value)?value:undefined)
  }
  if(style.bold!==undefined&&typeof style.bold!=='boolean')invalid(path+'.bold','应为布尔值 true 或 false')
  if(style.color!==undefined&&(typeof style.color!=='string'||!/^[a-f\d]{6}$/i.test(style.color)))invalid(path+'.color','应为六位十六进制字符串，不带 #')
  if(style.font!==undefined&&!validCanvasFont(style.font))invalid(path+'.font','应为 1–80 字符的字体名，可用文字、数字、空格、点、下划线和连字符')
  if(style.align!==undefined&&!textAlignments.includes(style.align))invalid(path+'.align','应为 left、center 或 right',textAlignments)
}
export function loadElements(page:Page,input:Page){
  if(input.canvas!==undefined)page.canvas=canvasOf(input.canvas)
  if(input.layerOrder!==undefined){
    const order=input.layerOrder
    if(!Array.isArray(order)||order.length>4096||new Set(order).size!==order.length||order.some(id=>typeof id!=='string'||!/^(text|image|chart|table|rect|vector)-[\w-]{1,100}$/.test(id)))throw Error('元素图层顺序无效')
    page.layerOrder=order.slice()
  }
  if(input.adjustments){
    if(Object.keys(input.adjustments).length>512)throw Error('元素过多')
    for(const [key,value] of Object.entries(input.adjustments)){
      if(!/^(text|image|chart|table|rect|vector)-[\w-]{1,100}$/.test(key))throw Error('元素编号无效')
      validate(value,'adjustments.'+key)
    }
    page.adjustments=input.adjustments
  }
  if(input.vectors){
    if(!Array.isArray(input.vectors)||input.vectors.length>32||new Set(input.vectors.map(item=>item.id)).size!==input.vectors.length)throw Error('矢量图重复或过多')
    page.vectors=input.vectors.map(item=>{
      checkBox(item)
      if(!/^vector-[\w-]{1,80}$/.test(item.id)||!/^assets\/[\w-]+\.svg$/.test(item.ref))throw Error('矢量图引用无效')
      return {...bounds(item),id:item.id,ref:item.ref}
    })
  }
}
function hash(text:string){
  let code=2166136261
  for(let index=0;index<text.length;index++)code=Math.imul(code^text.charCodeAt(index),16777619)
  return (code>>>0).toString(36)
}
export function compose(deck:Deck,index:number,items:Element[],errors:string[]){
  const page=deck.pages[index],counts=new Map<string,number>(),legacyCounts=new Map<string,number>()
  const aliases=new Map<string,string>(),invalid:string[]=[]
  for(const placement of page.vectors??[]){
    const data=deck.assets?.[placement.ref]?.data
    if(!data?.startsWith(vectorPrefix)){errors.push('缺少矢量图：'+placement.ref);continue}
    items.push({kind:'image',...bounds(placement),data,id:placement.id,asset:placement.ref})
  }
  for(const item of items){
    // Canvas IDs are explicit and never take part in template ID migration.
    if(item.id?.match(/^(text|image|rect)-canvas-/))continue
    if(item.kind==='image'&&!item.asset&&!item.tex){
      if(item.data===page.picture?.data)item.asset='picture'
      else item.asset=page.course?.images.find(image=>deck.assets?.[image.ref]?.data===item.data)?.ref??
        [deck.design?.brand?.logo,deck.design?.brand?.background].find(ref=>ref&&deck.assets?.[ref]?.data===item.data)
    }
    if(item.kind==='text'&&item.value){
      const matches=(['title','body','source'] as const).filter(field=>page[field].includes(item.value))
      if(matches.length===1){
        const field=matches[0],offset=page[field].indexOf(item.value)
        if(offset===page[field].lastIndexOf(item.value))item.origin={field,offset}
      }
    }
    const semantic=item.kind==='text'?item.origin?item.origin.field+':'+item.origin.offset:item.value:
      item.kind==='image'?item.tex??'picture-'+(page.course?.images.findIndex(image=>image.ref===item.asset)??0):
      item.kind==='rect'?String(item.w)+'x'+item.h:item.kind
    const legacy=item.kind+'-'+hash(semantic)
    const occurrence=legacyCounts.get(legacy)??0
    legacyCounts.set(legacy,occurrence+1)
    const anchor=item.kind==='text'&&item.origin?.field==='body'
      ?'body-value:'+item.value:item.kind==='text'&&!item.origin&&item.role?'role:'+item.role+':'+item.value:semantic
    const identity=item.kind+'-'+hash(anchor)
    const ordinal=counts.get(identity)??0
    counts.set(identity,ordinal+1)
    item.id??=identity+'-'+ordinal
    const old=legacy+'-'+occurrence
    if(old!==item.id&&!item.id.startsWith('vector-'))aliases.set(old,item.id)
    const style=page.adjustments?.[item.id]??(aliases.has(old)?page.adjustments?.[old]:undefined)
    if(!style)continue
    try{checkBox({...bounds(item),...style})}catch{invalid.push(item.id);continue}
    if(item.kind==='table'&&(style.w||style.h)){
      item.widths=item.widths.map(value=>value*(style.w??item.w)/item.w)
      item.heights=item.heights.map(value=>value*(style.h??item.h)/item.h)
    }
    Object.assign(item,style)
    if(item.kind==='text'){
      // The layout and PDF renderer encode left alignment as absent.
      if(style.align==='left')delete item.align
      if(style.size&&!style.h)item.h=item.size*1.32
      if(item.runs)item.runs=item.runs.map(run=>({...run,...(style.font&&{font:style.font}),...(style.size&&{size:style.size}),...(style.color&&{color:style.color}),...(style.bold!==undefined&&{bold:style.bold})}))
      if(units(item.value)*item.size>item.w+item.size||item.y+item.h>721||item.h<item.size)errors.push('调整后文字溢出 · 缩小字号或拆页')
    }
  }
  if(page.layerOrder){
    const rank=new Map(page.layerOrder.map((id,n)=>[id,n]))
    const background=items[0]
    const depth=(item:Element)=>item===background?-1:rank.get(item.id!)??rank.size
    items.sort((a,b)=>depth(a)-depth(b))
  }
  const stale=Object.keys(page.adjustments??{}).filter(id=>!aliases.has(id)&&!items.some(item=>item.id===id))
  return {aliases,invalid,stale}
}
export function describe(item:Element){
  const base={id:item.id!,kind:item.kind,...bounds(item)}
  switch(item.kind){
    case 'text':return {...base,text:item.value,origin:item.origin,color:item.color,size:item.size,font:item.font,bold:item.bold,align:item.align??'left'}
    case 'image':return {...base,asset:item.asset,tex:item.tex,svg:item.asset&&item.data.startsWith(vectorPrefix)?sourceOf(item.data):undefined}
    case 'rect':return {...base,color:item.color}
    case 'table':return {...base,rows:item.cells.map(row=>row.map(cell=>cell.lines.join(' ')))}
    case 'chart':return {...base,name:item.name,labels:item.labels,series:item.series,chartType:item.chartType}
  }
}
export function applyElements(original:Page,items:Element[],patches:ElementPatch[],assets:Record<string,Picture>){
  if(!Array.isArray(patches)||!patches.length||patches.length>128)throw Error('请提供 1–128 项元素修改')
  const page={...original,adjustments:{...original.adjustments}}
  if(page.canvas)page.canvas={...page.canvas,items:page.canvas.items.map(item=>({...item}))}
  const native=new Map(page.canvas?.items.map(item=>[canvasId(item),item]))
  const linked=page.canvas?.diagram?editLinked(page.canvas):undefined
  function siblings(node?:CanvasItem){
    return node?.group?page.canvas!.items.filter(other=>other.group===node.group):node?[node]:[]
  }
  function reorder(id:string,layer:NonNullable<ElementPatch['layer']>,group:CanvasItem[]){
    if(!['front','back','forward','backward'].includes(layer)||id===items[0].id)throw Error('图层操作无效，不能移动页面底色')
    const ids=new Set([id,...group.map(canvasId)])
    const order=page.layerOrder?.filter(key=>items.some(i=>i.id===key))??[]
    for(const item of items.slice(1))if(!order.includes(item.id!))order.push(item.id!)
    const moving=order.filter(key=>ids.has(key)),others=order.filter(key=>!ids.has(key))
    const pos=order.indexOf(moving[0])
    const at=layer==='back'?0:layer==='front'?others.length:Math.max(0,pos+(layer==='forward'?1:-1))
    others.splice(at,0,...moving)
    page.layerOrder=others
  }
  const replacements:{field:'title'|'body'|'source';start:number;end:number;text:string}[]=[]
  function store(picture:Picture){
    const ref='assets/'+crypto.randomUUID()+'.svg'
    assets[ref]=picture
    return ref
  }
  const seen=new Set<string>()
  for(const [index,patch] of patches.entries()){
    const path=`elements[${index}]`
    if(!patch||typeof patch!=='object'||Array.isArray(patch))invalid(path,'应为元素修改对象')
    const {id:explicit,role,ordinal,reset,svg,nodeEdit,replace,start,end,layer,group,locked,...style}=patch
    let id=explicit
    if(role!==undefined){
      if(explicit!==undefined||typeof role!=='string'||!role.trim())throw Error('请选择 id 或 role 之一')
      const matches=items.filter(item=>item.role===role)
      const n=ordinal??1
      if(!Number.isInteger(n)||n<1||n>matches.length||matches.length>1&&ordinal===undefined)
        throw Error('该角色匹配 '+matches.length+' 个元素，需按 preview 指定 ordinal（从 1 开始）')
      id=matches[n-1].id
    }else if(ordinal!==undefined)throw Error('ordinal 需要 role')
    if(!id)throw Error('需要 id 或 role')
    validate(style,path)
    if(id==='new'&&svg){
      checkBox(style as Box)
      page.vectors=[...page.vectors??[],{id:'vector-'+crypto.randomUUID(),ref:store(vector(svg).picture),...bounds(style as Box)}]
      continue
    }
    const short=page.canvas?.items.find(value=>value.id===id)
    if(short&&!items.some(value=>value.id===id))id=canvasId(short)
    const item=items.find(value=>value.id===id)
    if(!item&&reset===true&&Object.hasOwn(page.adjustments,id)&&!seen.has(id)){
      seen.add(id);delete page.adjustments[id];continue
    }
    if(!item||seen.has(id)||typeof id!=='string'||!id)throw Error('元素已变化或重复，请重新引用')
    seen.add(id)
    const node=native.get(id)
    if(!node&&(group!==undefined||locked!==undefined))throw Error('仅画布元素支持分组与锁定')
    if(node){
      if(linked&&(group!==undefined||locked!==undefined))throw Error('图解自动管理分组，锁定或改组请先解除联动')
      if(node.locked&&locked!==false)throw Error('元素已锁定，请先解锁')
      if(locked!==undefined)node.locked=locked
      if(group===null)delete node.group
      else if(group!==undefined)node.group=group
    }
    if(reset!==undefined&&typeof reset!=='boolean')throw Error('还原参数无效')
    if(reset){delete page.adjustments[id];continue}
    if(node&&linked)linked.move(node,item,style)
    const related=siblings(node)
    if(layer!==undefined||style.x!==undefined||style.y!==undefined){
      if(related.some(other=>other!==node&&other.locked))throw Error('组内有锁定元素，请先解锁')
      if(layer!==undefined)reorder(id,layer,related)
      for(const other of related){
        if(other===node)continue
        const key=canvasId(other),old=items.find(entry=>entry.id===key)
        if(!old)throw Error('画布分组已变化')
        const adjusted={...page.adjustments[key],...(style.x!==undefined&&{x:old.x+style.x-item.x}),...(style.y!==undefined&&{y:old.y+style.y-item.y})}
        if(Object.keys(adjusted).length){checkBox({...bounds(old),...adjusted});page.adjustments[key]=adjusted}
      }
    }
    if(replace!==undefined){
      if(item.kind!=='text'||typeof replace!=='string')throw Error('无法唯一定位原文，请改用页面字段')
      const from=start??0,to=end??item.value.length
      if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<=from||to>item.value.length)throw Error('选文范围无效')
      if(node?.kind==='text'){
        node.text=item.value.slice(0,from)+replace+item.value.slice(to)
        linked?.replace(node.id,node.text)
      }
      else if(item.origin){
        const {field,offset}=item.origin
        replacements.push({field,start:offset+from,end:offset+to,text:replace})
      }else throw Error('无法唯一定位原文，请改用页面字段')
    }
    if(svg!==undefined||nodeEdit){
      if(item.kind!=='image'||!item.asset||nodeEdit&&!item.data.startsWith(vectorPrefix))throw Error('请选择可编辑图片')
      const picture=vector(svg??sourceOf(item.data),nodeEdit).picture
      if(node?.kind==='image')node.ref=store(picture)
      else if(item.asset==='picture')page.picture=picture
      else if(item.id?.startsWith('vector-'))page.vectors=page.vectors?.map(value=>value.id===id?{...value,ref:store(picture)}:value)
      else if(page.course){
        if(!page.course.images.some(value=>value.ref===item.asset))throw Error('全稿品牌图片请在演示文稿设置中替换')
        if(page.course.images.filter(value=>value.ref===item.asset).length!==1)throw Error('同页重复素材，请先拆分引用')
        page.course={...page.course,images:page.course.images.map(value=>value.ref===item.asset?{...value,ref:store(picture)}:value)}
      }
    }
    if(!Object.keys(style).length)continue
    if(item.kind!=='text')for(const key of ['size','bold','font','align'] as const){
      if(style[key]!==undefined)invalid(path+'.'+key,`仅支持文字元素，当前为 ${item.kind}`)
    }
    if(!['text','rect','chart'].includes(item.kind)&&style.color!==undefined)invalid(path+'.color',`不支持 ${item.kind} 元素`)
    checkBox({...bounds(item),...style})
    page.adjustments[id]={...page.adjustments[id],...style}
  }
  for(const change of replacements.sort((left,right)=>right.start-left.start)){
    const {field,start,end,text}=change
    if(replacements.some(other=>other!==change&&field===other.field&&start<other.end&&end>other.start))throw Error('替换范围重叠')
    page[field]=page[field].slice(0,start)+text+page[field].slice(end)
  }
  if(page.source.length>500||/[\r\n]/.test(page.source)||!page.title.trim()&&original.title.trim())throw Error('文字格式无效')
  const result=linked?.finish(page)??page
  loadElements(result,result)
  return result
}
