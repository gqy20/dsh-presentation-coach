import {drawables} from './geometry'
import type {Sheet} from './layout'

export const viewingModes={original:'原始',room:'普通会议室',far:'远距离',bright:'明亮低对比',gray:'灰度'}
export const widths=[640,960,1280,1600,1920] as const
export type Viewing={mode:keyof typeof viewingModes;inches:number;meters:number;width:number}
export const defaultViewing:Viewing={mode:'original',inches:120,meters:8,width:1920}
const round=(n:number)=>Math.round(n*10)/10
export function viewingScale({inches,meters,width,mode}:Viewing){
  if(!Object.hasOwn(viewingModes,mode)||!Number.isFinite(inches)||inches<20||inches>600||
    !Number.isFinite(meters)||meters<.5||meters>100||!widths.some(w=>w===width))throw Error('请检查观看环境参数')
  // Fill a 16:9 screen. Compare apparent width to a 120-inch screen at 4 m.
  const mm=inches*25.4*16/Math.hypot(16,9)/1280
  const angle=(px:number)=>2*Math.atan(px*mm/(2000*meters))*10800/Math.PI
  return {mm,angle,scale:mode==='far'?Math.min(1,angle(1280)/(2*Math.atan(120*25.4*16/Math.hypot(16,9)/8000)*10800/Math.PI)):1}
}

// These are review cues, not a visibility guarantee. Measure the font's em box,
// not the glyph or an OCR guess at the contents of an image.
export function viewingReview(sheet:Sheet,view:Viewing){
  const {mm,angle}=viewingScale(view)
  const text:{id?:string;sample:string;size:number;mm:number;arcmin:number;pixels:number}[]=[]
  let lines=0,thinnest=Infinity
  for(const node of drawables(sheet.items)){
    if(node.kind==='text'&&node.value.trim()){
      const sizes=node.runs?.flatMap(r=>r.text.trim()?[r.size??node.size]:[])
      const size=sizes?.length?Math.min(...sizes):node.size,pixels=size*view.width/1280
      if(angle(size)<20||pixels<16)text.push({id:node.id,sample:Array.from(node.value.trim()).slice(0,20).join(''),
        size:round(size),mm:round(size*mm),arcmin:round(angle(size)),pixels:round(pixels)})
    }else if(node.kind==='rect'&&node.opacity!==0){
      // Routed lines often have a 1 px bounding box but a 2–3 px stroke.
      const width=node.route?.width??(node.path&&!node.solid?2.5:Math.max(node.w,node.h)>=16?Math.min(node.w,node.h):0)
      if(width>0&&(angle(width)<1||width*view.width/1280<1.5)){
        lines++;thinnest=Math.min(thinnest,width)
      }
    }
  }
  text.sort((a,b)=>a.size-b.size)
  return {smallText:text.length,examples:text.slice(0,3),lines,
    ...(lines&&{thinnest:{width:thinnest,arcmin:round(angle(thinnest)),pixels:round(thinnest*view.width/1280)}})}
}
