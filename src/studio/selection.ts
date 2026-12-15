import {bounds,intersects,type Box} from './elements'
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
export function pick(items:Element[],box:Box){
  return items.filter(item=>item.w>0&&item.h>0&&!(item.kind==='rect'&&item.w>=1279&&item.h>=719)&&intersects(item,box))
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
