import {bounds,checkBox,intersects,type Box,type ElementPatch} from './elements'
import type {Element} from './geometry'
export const clamp=(value:number,max:number,min=0)=>Math.min(max,Math.max(min,value))
export function union(items:Box[]):Box{
  const x=Math.min(...items.map(item=>item.x)),y=Math.min(...items.map(item=>item.y))
  return {x,y,w:Math.max(...items.map(item=>item.x+item.w))-x,h:Math.max(...items.map(item=>item.y+item.h))-y}
}
export function snap(box:Box,others:Box[],threshold:number){
  function axis(start:number,size:number,limit:number,targets:number[]){
    let position=start,distance=threshold,guide:number|undefined
    for(const marker of [0,limit/2,limit,...targets])for(const offset of [0,size/2,size]){
      const delta=Math.abs(marker-start-offset)
      if(delta<distance&&marker>=offset&&marker-offset+size<=limit){position=marker-offset;guide=marker;distance=delta}
    }
    return {position:clamp(position,limit-size),guide}
  }
  const horizontal=axis(box.x,box.w,1280,others.flatMap(item=>[item.x,item.x+item.w/2,item.x+item.w]))
  const vertical=axis(box.y,box.h,720,others.flatMap(item=>[item.y,item.y+item.h/2,item.y+item.h]))
  return {box:{...bounds(box),x:horizontal.position,y:vertical.position},vertical:horizontal.guide,horizontal:vertical.guide}
}
export function distribute(items:Element[],axis:'x'|'y'){
  const ordered=[...items].sort((left,right)=>left[axis]-right[axis])
  const size=axis==='x'?'w':'h',last=ordered.at(-1)!
  let position=ordered[0][axis]
  const gap=(last[axis]+last[size]-position-ordered.reduce((sum,item)=>sum+item[size],0))/(ordered.length-1)
  if(gap<0)throw Error('可用间距不足，请先拉开元素')
  return ordered.map(item=>{
    const patch={id:item.id!,[axis]:position}
    position+=item[size]+gap
    return patch
  })
}
export const alignLabels={
  left:'左对齐',centerX:'水平居中',right:'右对齐',
  top:'顶对齐',centerY:'垂直居中',bottom:'底对齐',baseline:'文字基线对齐',
  spaceX:'横向等距',spaceY:'纵向等距',
  pageX:'页面水平居中',pageY:'页面垂直居中',page:'页面正中'
}
export type Alignment=keyof typeof alignLabels

export function alignElements(items:Element[],mode:Alignment):ElementPatch[]{
  if(!items.length||items.some(item=>!item.id))throw Error('请重新选择元素')
  const group=union(items)
  const dx=(1280-group.w)/2-group.x,dy=(720-group.h)/2-group.y
  let patches:ElementPatch[]
  if(mode==='spaceX'||mode==='spaceY'){
    if(items.length<3)throw Error('等距分布至少需要三个元素')
    patches=distribute(items,mode==='spaceX'?'x':'y')
  }else if(mode==='baseline'){
    const texts=items.filter(item=>item.kind==='text')
    if(texts.length!==items.length)throw Error('基线对齐仅适用于文字')
    // SVG 和 PDF 的基线均为 y + size。以最上方基线为准，保留所有字号。
    const min=Math.max(...texts.map(t=>t.size))
    const max=Math.min(...texts.map(t=>720-t.h+t.size))
    if(min>max)throw Error('文字基线超出画布')
    const baseline=clamp(Math.min(...texts.map(t=>t.y+t.size)),max,min)
    patches=texts.map(t=>({id:t.id!,y:baseline-t.size}))
  }else{
    patches=items.map(item=>{
      const id=item.id!
      switch(mode){
        case 'left':return {id,x:group.x}
        case 'right':return {id,x:group.x+group.w-item.w}
        case 'centerX':return {id,x:group.x+(group.w-item.w)/2}
        case 'top':return {id,y:group.y}
        case 'bottom':return {id,y:group.y+group.h-item.h}
        case 'centerY':return {id,y:group.y+(group.h-item.h)/2}
        case 'pageX':return {id,x:item.x+dx}
        case 'pageY':return {id,y:item.y+dy}
        case 'page':return {id,x:item.x+dx,y:item.y+dy}
      }
    })
  }
  const byId=new Map(patches.map(p=>[p.id,p]))
  const next=items.map(item=>({...bounds(item),...byId.get(item.id!)}))
  next.forEach(checkBox)
  if(!mode.startsWith('page')){
    for(let i=0;i<next.length;i++)for(let j=0;j<i;j++){
      if(intersects(next[i],next[j])&&!intersects(items[i],items[j]))throw Error('对齐会使所选元素重叠，请先拉开间距')
    }
  }
  return patches.filter(p=>{
    const item=items.find(i=>i.id===p.id)!
    return p.x!==undefined&&p.x!==item.x||p.y!==undefined&&p.y!==item.y
  })
}
export function pick(items:Element[],box:Box){
  const marquee=box.w>1&&box.h>1
  return items.filter(item=>{
    if(item.w<=0||item.h<=0||!intersects(item,box))return false
    if(item.kind==='rect'&&item.w>=1279&&item.h>=719&&!item.id?.startsWith('rect-canvas-'))return false
    if(!marquee)return true
    if(item.role==='background'||item.kind==='image'&&item.usage==='background')return false
    // Marquee selection of a heading shouldn't drag its backdrop along.
    const backdrop=item.kind==='image'||item.kind==='rect'&&!!item.gradient
    return !(backdrop&&item.x<=box.x&&item.y<=box.y&&item.x+item.w>=box.x+box.w&&item.y+item.h>=box.y+box.h&&item.w*item.h>box.w*box.h*1.5)
  })
}
export async function capture(svg:SVGSVGElement,box:Box){
  const clone=svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('width','1280');clone.setAttribute('height','720')
  const image=new Image(),canvas=document.createElement('canvas')
  const scale=Math.min(2,960/Math.max(box.w,box.h))
  canvas.width=Math.max(1,Math.ceil(box.w*scale));canvas.height=Math.max(1,Math.ceil(box.h*scale))
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml'}))
  try{
    image.src=url;await image.decode()
    const context=canvas.getContext('2d')!
    context.fillStyle='white';context.fillRect(0,0,canvas.width,canvas.height)
    context.drawImage(image,box.x,box.y,box.w,box.h,0,0,canvas.width,canvas.height)
    return canvas.toDataURL('image/png').split(',')[1]
  }finally{URL.revokeObjectURL(url)}
}
