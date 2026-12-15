import {typography as style, units, type Run} from './geometry'
import type {Group} from './course-blocks'

export type Box={x:number;y:number;w:number;h:number}
export const box=(x:number,y:number,w:number,h:number):Box=>({x,y,w,h})
export type Line={
  value:string;bold?:boolean;size?:number;color?:string;code?:boolean;font?:string
  before?:number;right?:boolean;tracking?:number;runs?:Run[]
}
type Painter={
  stack:(lines:Line[],area:Box,center?:boolean,gap?:number)=>void
  rect:(area:Box,color:string)=>void
  accent:string
  gap?:number
}
const palette=style.editor
const panelLeft=552,panelWidth=636,barHeight=63

function stripe(rect:Painter['rect'],top:number,height:number){
  rect(box(panelLeft,top,panelWidth,height),palette.highlight)
  rect(box(panelLeft,top,4,height),palette.accent)
}

export function drawContext({stack,rect,accent,gap}:Painter,groups:Group[]){
  const [history,context]=groups
  const count=Math.max(1,history.lines.length,context.lines.length)
  const pitch=Math.min(Math.floor(258/count),44+(gap??30))
  const height=barHeight+46+count*pitch
  const top=157
  rect(box(panelLeft,top,panelWidth,height),palette.background)
  rect(box(panelLeft,top,panelWidth,barHeight),palette.bar)
  const left=panelLeft+26
  stack([{value:history.heading,size:31,bold:true,color:accent}],box(92,top,420,barHeight))
  stack([{value:context.heading,size:31,bold:true,color:palette.ink}],box(left,top,584,barHeight))
  const rowsTop=top+barHeight+20
  history.lines.forEach((value,index)=>{
    stack([{value,size:29.33,color:style.bodyInk}],box(92,rowsTop+pitch*index,426,pitch))
  })
  context.lines.forEach((line,index)=>{
    const strong=/^\*\*.+\*\*$/.test(line)
    const value=strong?line.slice(2,-2):line
    const match=value.match(/^(.{1,10}?)(?:　+|\s{2,}|：)\s*(.+)$/)
    const y=rowsTop+pitch*index
    if(strong)stripe(rect,y+3,pitch-6)
    if(match)stack([{value:match[1],size:25,bold:strong,color:strong?palette.accent:palette.muted}],box(left,y,153,pitch))
    const indent=match?165:0
    stack([{value:match?.[2]??value,size:29.33,bold:strong,color:strong?palette.accent:palette.ink}],
      box(left+indent,y,584-indent,pitch))
  })
}

export function drawCode({stack,rect}:Painter,caption:string,code:string[],highlight:number|undefined,area:Box){
  const editor=!!caption
  const height=editor?Math.min(423,area.h):area.h
  const top=editor?Math.min(163,area.y+(area.h-height)/2):area.y
  rect(box(panelLeft,top,panelWidth,height),palette.background)
  if(editor){
    const [filename,...tags]=caption.split(/　+|\s{2,}/)
    const tag=tags.join('　')
    const tagWidth=tag?Math.min(300,Math.ceil(units(tag)*19)+20):0
    rect(box(panelLeft,top,panelWidth,barHeight),palette.bar)
    stack([{value:filename,font:style.code,size:25,bold:true,color:palette.ink}],
      box(panelLeft+26,top,panelWidth-64-tagWidth,barHeight))
    if(tag)stack([{value:tag,size:19,color:palette.muted,right:true}],
      box(panelLeft+panelWidth-26-tagWidth,top,tagWidth,barHeight))
  }
  const start=top+(editor?barHeight:0)
  const room=top+height-start
  const pitch=Math.min(48,(room-24)/Math.max(1,code.length))
  const first=start+(room-pitch*code.length)/2
  const inset=editor?72:30
  const width=panelWidth-inset-26
  const longest=Math.max(1,...code.map(line=>units(line)))
  const size=Math.max(19,Math.min(23.33,Math.floor(width/longest),Math.floor(pitch/1.4)))
  code.forEach((value,index)=>{
    const y=first+index*pitch
    const bold=index+1===highlight
    if(bold)stripe(rect,y,pitch)
    if(editor)stack([{value:String(index+1),size:20,color:palette.muted,code:true,right:true}],box(panelLeft,y,47,pitch))
    const runs=value.match(/[\x00-\x7f]+|[^\x00-\x7f]+/g)?.map(text=>({
      text,bold,font:/^[\x00-\x7f]/.test(text)?style.code:style.font
    }))
    stack([{value,size,color:palette.ink,code:true,bold,runs}],box(panelLeft+inset,y,width,pitch))
  })
}

export function drawCoverText({stack,accent,gap}:Painter,title:string,intro:string[],extra:Line[]){
  const series=title.match(/^(第[一二三四五六七八九十百零〇两\d]+课)[　\s]+(.+)$/)
  const header={size:22,bold:true,font:style.sans}
  if(series){
    const labelWidth=Math.max(92,Math.ceil(units(series[1])*23)+20)
    stack([{...header,value:series[1],tracking:1,color:style.lesson}],box(92,42,labelWidth,46))
    stack([{...header,value:series[2],tracking:2,color:'056E70'}],box(92+labelWidth,42,900-labelWidth,46))
  }else stack([{...header,value:title,color:accent}],box(92,40,900,46))
  const [subtitle,main,...credits]=intro
  const focus=main||subtitle||title
  const size=Math.min(style.cover,Math.max(45,Math.floor(640/units(focus))-3))
  stack([{value:focus,bold:true,size,font:style.serif,color:'15343A',tracking:3}],box(85,main?211:182,660,167))
  if(main){
    const runs=subtitle.match(/[A-Za-z][A-Za-z0-9.-]* *|[^A-Za-z]+/g)?.map(text=>{
      const latin=/^[A-Za-z]/.test(text)
      return {text,bold:true,font:latin?style.latin:style.sans,size:latin?44:39,tracking:latin?-1.1:.4}
    })
    stack([{value:subtitle,bold:true,color:accent==='006A70'?'00696D':accent,size:39,font:style.sans,runs}],box(93,350,660,79))
  }
  const speaker=credits.find(line=>/^主讲[　\s]/.test(line))
  const creditLines=[...(speaker?[speaker]:[]),...credits.filter(line=>line!==speaker)].map(value=>{
    const match=value.match(/^(主讲[　\s]+)(\S+)(.*)$/)
    const runs=match?[{text:match[1],bold:false},{text:match[2],bold:true,size:25},{text:match[3],bold:false,color:'425B5E'}]:undefined
    return {value,runs,font:style.sans,color:match?'1D3739':'41595D',size:21}
  })
  stack([...creditLines,...extra],box(93,506,803,144),false,gap??22)
}
