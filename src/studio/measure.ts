import {fontFamily,typography,units,type Run} from './geometry'
import {mixedRuns,type FontOptions} from './mixed-fonts'
const cache=new Map<string,number>()
let ctx:CanvasRenderingContext2D|null|undefined
export function measure(text:string,size:number,face:string,bold:boolean,italic=false,tracking=0){
  const estimate=()=>units(text)*size+(tracking?Array.from(text).length*tracking:0)
  if(typeof document==='undefined')return estimate()
  if(ctx===undefined){
    ctx=document.createElement('canvas').getContext('2d')
    document.fonts?.addEventListener('loadingdone',()=>cache.clear())
  }
  if(!ctx)return estimate()
  const font=(italic?'italic ':'')+(bold?'bold ':'')+size+'px '+fontFamily(face)
  const key=tracking+'\n'+font+'\n'+text
  const hit=cache.get(key)
  if(hit!==undefined)return hit
  ctx.font=font
  ctx.letterSpacing=tracking+'px'
  const width=ctx.measureText(text).width
  if(cache.size>=4096)cache.clear()
  cache.set(key,width)
  return width
}


// Times Roman advance widths (em) for headless bibliography layout.
function romanWidth(text:string){
  let width=0
  for(const c of text.normalize('NFD').replace(/\p{M}/gu,'')){
    width+=/[ .,]/.test(c)?.25:/[iljtfr:;]/.test(c)?.31:/[()\[\]-]/.test(c)?.333:
      /[acez]/.test(c)?.444:/[s]/.test(c)?.389:/[mwMW]/.test(c)?.82:
      /[A-Z]/.test(c)?.69:/[a-z0-9–]/.test(c)?.5:units(c)
  }
  return width
}
export type Face=FontOptions&{bibliography?:boolean;font?:string;bold?:boolean}
export function spanWidth(runs:Run[],size:number,face:Face&{tracking?:number}){
  return runs.reduce((sum,r)=>sum+measure(r.text,r.size??size,r.font??face.font??typography.font,!!face.bold||r.bold,r.italic,r.tracking??face.tracking),0)
}
// Retain the conservative export estimate when canvas is absent or narrower.
export function lineWidth(runs:Run[],size:number,face:Face){
  if(!face.bibliography&&typeof document==='undefined')return (value:string,_start:number)=>units(value)*size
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
    if(face.bibliography){
      const estimate=slice.reduce((sum,r)=>sum+(r.size??size)*(r.font==='Times New Roman'?romanWidth(r.text)*(r.bold?1.05:1):units(r.text)),0)
      return 1.025*Math.max(estimate,typeof document==='undefined'?0:spanWidth(slice,size,face))
    }
    return Math.max(units(value)*size,spanWidth(slice,size,face))
  }
}
