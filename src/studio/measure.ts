import {fontFamily,typography,units,type Run} from './geometry'
import {mixedRuns,type FontOptions} from './mixed-fonts'
const cache=new Map<string,number>()
let ctx:CanvasRenderingContext2D|null|undefined
export function measure(text:string,size:number,face:string,bold:boolean,italic=false){
  if(typeof document==='undefined')return units(text)*size
  if(ctx===undefined){
    ctx=document.createElement('canvas').getContext('2d')
    document.fonts?.addEventListener('loadingdone',()=>cache.clear())
  }
  if(!ctx)return units(text)*size
  const font=(italic?'italic ':'')+(bold?'bold ':'')+size+'px '+fontFamily(face)
  const key=font+'\n'+text
  const hit=cache.get(key)
  if(hit!==undefined)return hit
  ctx.font=font
  const width=ctx.measureText(text).width
  if(cache.size>=4096)cache.clear()
  cache.set(key,width)
  return width
}


export type Face=FontOptions&{font?:string;bold?:boolean}
export function spanWidth(runs:Run[],size:number,face:Face){
  return runs.reduce((sum,r)=>sum+measure(r.text,r.size??size,r.font??face.font??typography.font,!!face.bold||r.bold,r.italic),0)
}
// Retain the conservative export estimate when canvas is absent or narrower.
export function lineWidth(runs:Run[],size:number,face:Face){
  if(typeof document==='undefined')return (value:string,_start:number)=>units(value)*size
  const parts=mixedRuns('',runs,size,face)
  return (value:string,start:number)=>{
    let i=0
    const slice:Run[]=[]
    for(const part of parts){
      const text=part.text.slice(Math.max(0,start-i),Math.max(0,start+value.length-i))
      if(text)slice.push({...part,text})
      i+=part.text.length
      if(i>=start+value.length)break
    }
    return Math.max(units(value)*size,spanWidth(slice,size,face))
  }
}
