import type {Deck,Page,Picture} from './model'
import {units,type Element} from './geometry'
import {vector,vectorPrefix,sourceOf,type NodeEdit} from './vectors'

export type Box={x:number;y:number;w:number;h:number}
export type Adjustment=Partial<Box>&{color?:string;size?:number;bold?:boolean}
export type Placement={id:string;ref:string}&Box
export type ElementPatch=Adjustment&{id?:string;role?:string;ordinal?:number;reset?:boolean;svg?:string;nodeEdit?:NodeEdit;replace?:string;start?:number;end?:number}
export type Reference={key?:string;number:number;box:Box;elements:ReturnType<typeof describe>[];label:string;shot?:string;excerpt?:string;start?:number;end?:number;node?:number}
export function bounds({x,y,w,h}:Box){return {x,y,w,h}}
export function intersects(left:Box,right:Box){
  return left.x<right.x+right.w&&left.y<right.y+right.h&&left.x+left.w>right.x&&left.y+left.h>right.y
}
export function checkBox(box:Box){
  if(!Object.values(bounds(box)).every(Number.isFinite)||box.x<0||box.y<0||box.w<1||box.h<1||box.x+box.w>1280.01||box.y+box.h>720.01)throw Error('选区或元素超出画布')
}
function validate(style:Adjustment){
  if(!style||Array.isArray(style)||typeof style!=='object'||Object.keys(style).some(key=>!['x','y','w','h','color','bold','size'].includes(key))||
    Object.values(bounds(style as Box)).some(value=>value!==undefined&&(!Number.isFinite(value)||value<0||value>1280))||
    style.size!==undefined&&(!Number.isFinite(style.size)||style.size<8||style.size>180)||
    style.bold!==undefined&&typeof style.bold!=='boolean'||style.color!==undefined&&(typeof style.color!=='string'||!/^([a-f\d]{6})$/i.test(style.color)))throw Error('元素样式或位置无效')
}
export function loadElements(page:Page,input:Page){
  if(input.adjustments){
    if(Object.keys(input.adjustments).length>512)throw Error('元素过多')
    for(const [key,value] of Object.entries(input.adjustments)){
      if(!/^(text|image|chart|table|rect|vector)-[\w-]{1,100}$/.test(key))throw Error('元素编号无效')
      validate(value)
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
      if(style.size&&!style.h)item.h=item.size*1.32
      if(item.runs)item.runs=item.runs.map(run=>({...run,...(style.size&&{size:style.size}),...(style.color&&{color:style.color}),...(style.bold!==undefined&&{bold:style.bold})}))
      if(units(item.value)*item.size>item.w+item.size||item.y+item.h>721||item.h<item.size)errors.push('调整后文字溢出 · 缩小字号或拆页')
    }
  }
  const stale=Object.keys(page.adjustments??{}).filter(id=>!aliases.has(id)&&!items.some(item=>item.id===id))
  return {aliases,invalid,stale}
}
export function describe(item:Element){
  const base={id:item.id!,kind:item.kind,...bounds(item)}
  switch(item.kind){
    case 'text':return {...base,text:item.value,origin:item.origin,color:item.color,size:item.size,font:item.font,bold:item.bold}
    case 'image':return {...base,asset:item.asset,tex:item.tex,svg:item.asset&&item.data.startsWith(vectorPrefix)?sourceOf(item.data):undefined}
    case 'rect':return {...base,color:item.color}
    case 'table':return {...base,rows:item.cells.map(row=>row.map(cell=>cell.lines.join(' ')))}
    case 'chart':return {...base,name:item.name,labels:item.labels,series:item.series,chartType:item.chartType}
  }
}
export function applyElements(original:Page,items:Element[],patches:ElementPatch[],assets:Record<string,Picture>){
  if(!Array.isArray(patches)||!patches.length||patches.length>128)throw Error('请提供 1–128 项元素修改')
  const page={...original,adjustments:{...original.adjustments}}
  const replacements:{field:'title'|'body'|'source';start:number;end:number;text:string}[]=[]
  function store(picture:Picture){
    const ref='assets/'+crypto.randomUUID()+'.svg'
    assets[ref]=picture
    return ref
  }
  const seen=new Set<string>()
  for(const {id:explicit,role,ordinal,reset,svg,nodeEdit,replace,start,end,...style} of patches){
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
    validate(style)
    if(id==='new'&&svg){
      checkBox(style as Box)
      page.vectors=[...page.vectors??[],{id:'vector-'+crypto.randomUUID(),ref:store(vector(svg).picture),...bounds(style as Box)}]
      continue
    }
    const item=items.find(value=>value.id===id)
    if(!item&&reset===true&&Object.hasOwn(page.adjustments,id)&&!seen.has(id)){
      seen.add(id);delete page.adjustments[id];continue
    }
    if(!item||seen.has(id)||typeof id!=='string'||!id)throw Error('元素已变化或重复，请重新引用')
    seen.add(id)
    if(reset!==undefined&&typeof reset!=='boolean')throw Error('还原参数无效')
    if(reset){delete page.adjustments[id];continue}
    if(replace!==undefined){
      if(item.kind!=='text'||!item.origin||typeof replace!=='string')throw Error('无法唯一定位原文，请改用页面字段')
      const {field,offset}=item.origin,from=start??0,to=end??item.value.length
      if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<=from||to>item.value.length)throw Error('选文范围无效')
      replacements.push({field,start:offset+from,end:offset+to,text:replace})
    }
    if(svg!==undefined||nodeEdit){
      if(item.kind!=='image'||!item.asset||nodeEdit&&!item.data.startsWith(vectorPrefix))throw Error('请选择可编辑图片')
      const picture=vector(svg??sourceOf(item.data),nodeEdit).picture
      if(item.asset==='picture')page.picture=picture
      else if(item.id?.startsWith('vector-'))page.vectors=page.vectors?.map(value=>value.id===id?{...value,ref:store(picture)}:value)
      else if(page.course){
        if(!page.course.images.some(value=>value.ref===item.asset))throw Error('全稿品牌图片请在演示文稿设置中替换')
        if(page.course.images.filter(value=>value.ref===item.asset).length!==1)throw Error('同页重复素材，请先拆分引用')
        page.course={...page.course,images:page.course.images.map(value=>value.ref===item.asset?{...value,ref:store(picture)}:value)}
      }
    }
    if(!Object.keys(style).length)continue
    if(item.kind!=='text'&&(style.size!==undefined||style.bold!==undefined)||!['text','rect','chart'].includes(item.kind)&&style.color!==undefined)throw Error('该元素不支持此样式')
    checkBox({...bounds(item),...style})
    page.adjustments[id]={...page.adjustments[id],...style}
  }
  for(const change of replacements.sort((left,right)=>right.start-left.start)){
    const {field,start,end,text}=change
    if(replacements.some(other=>other!==change&&field===other.field&&start<other.end&&end>other.start))throw Error('替换范围重叠')
    page[field]=page[field].slice(0,start)+text+page[field].slice(end)
  }
  if(page.source.length>500||/[\r\n]/.test(page.source)||!page.title.trim()&&original.title.trim())throw Error('文字格式无效')
  loadElements(page,page)
  return page
}
