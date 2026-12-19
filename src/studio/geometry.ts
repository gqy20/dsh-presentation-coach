import theme from './theme.json'
import type {ChartType,ChartSort,ChartLabelPos,ChartFormat} from './chart-options'
import {formatValue} from './chart-options'
export type Element = {role?:string;requestedPt?:number;id?:string;asset?:string;tex?:string;origin?:{field:'title'|'body'|'source';offset:number}} & (
  | {kind:'text';x:number;y:number;w:number;h:number;value:string;size:number;color:string;bold:boolean;align?:'center'|'right';font?:string;tracking?:number;runs?:Run[]}
  | {kind:'rect';stroke?:string;radius?:number;path?:import('./diagram').PathPoint[];solid?:boolean;shape?:'circle'|'diamond'|'square'|'dash';x:number;y:number;w:number;h:number;color:string}
  | {kind:'image';x:number;y:number;w:number;h:number;data:string;svg?:string;crop?:{x:number;y:number;size:number;sizeY:number}}
  | {kind:'chart';x:number;y:number;w:number;h:number;name:string;labels:string[];series:{name:string;values:number[];color:string}[];chartType?:ChartType;sort?:ChartSort;labelPos?:ChartLabelPos;format?:ChartFormat;gap?:number;grid?:boolean;colors?:string[]}
  | {kind:'table';paddingX?:number;font?:string;score?:number;three?:boolean;x:number;y:number;w:number;h:number;widths:number[];heights:number[];cells:Cell[][];line:string})
export type Cell={lines:string[];runs?:(Run[]|undefined)[];size:number;bold:boolean;color:string;align?:'center'|'right'}
export type Run={text:string;italic?:boolean;doi?:string;bold:boolean;font?:string;color?:string;size?:number;tracking?:number}
export type Drawable=Exclude<Element,{kind:'table'|'chart'}>
export function drawables(items:Element[]):Drawable[]{
  const result:Drawable[]=[]
  for(const node of items){
    if(node.kind==='chart'){
      drawChart(node,result)
      continue
    }
    if(node.kind!=='table'){result.push(node);continue}
    if(node.three)for(const y of [node.y,node.y+node.h])result.push({kind:'rect',id:node.id,x:node.x,y:y-1,w:node.w,h:2,color:node.line})
    let top=node.y
    for(const [index,row] of node.cells.entries()){
      const height=node.heights[index]
      if(index>0&&(!node.three||index===1))result.push({kind:'rect',id:node.id,x:node.x,y:top-.75,w:node.w,h:1.5,color:node.line})
      let left=node.x
      for(const [column,cell] of row.entries()){
        const pitch=cell.size*1.4
        const start=top+(height-cell.lines.length*pitch)/2
        for(const [line,value] of cell.lines.entries()){
          result.push({kind:'text',id:node.id,font:node.font,x:left+(node.paddingX??10),y:start+line*pitch,w:node.widths[column]-2*(node.paddingX??10),h:pitch,
            size:cell.size,value,runs:cell.runs?.[line],color:cell.color,bold:cell.bold,align:cell.align})
        }
        left+=node.widths[column]
      }
      top+=height
    }
  }
  return result
}
function drawChart(node:Extract<Element,{kind:'chart'}>,result:Drawable[]){
  const {x,y,w,h,labels,series}=node
  const type=node.chartType??'bar',fmt=node.format,labelPos=node.labelPos??'outEnd'
  const text=(value:string,left:number,top:number,width:number,size=20,color=typography.ink,bold=false)=>{
    const fitted=Math.min(size,width/Math.max(units(value),1))
    result.push({kind:'text',id:node.id,x:left,y:top,w:width,h:fitted*1.4,value,size:fitted,color,bold})
  }
  const legend=(top:number)=>{
    if(series.length<2)return
    let left=x
    for(const s of series){
      result.push({kind:'rect',id:node.id,x:left,y:top+4,w:14,h:14,color:s.color})
      text(s.name,left+20,top,120,16)
      left+=20+Math.min(120,units(s.name)*16)+24
    }
  }
  if(type==='pie'||type==='donut'){
    const values=series[0].values,total=values.reduce((a,b)=>a+b,0)||1
    const cx=x+w/2,cy=y+h/2+16,r=Math.min(w,h-48)/2-30,inner=type==='donut'?r*.55:0
    text(node.name,x,y,w,20,typography.ink,true)
    let angle=-Math.PI/2
    values.forEach((value,i)=>{
      const sweep=value/total*Math.PI*2,end=angle+sweep,color=pieColor(i,node.colors)
      result.push({kind:'rect',id:node.id,...arcSlice(cx,cy,r,inner,angle,end),color,solid:true})
      const mid=angle+sweep/2,labelR=r+22
      const pct=(value/total*100).toFixed(1)+'%'
      text(pct,cx+labelR*Math.cos(mid)-30,cy+labelR*Math.sin(mid)-10,60,16)
      angle=end
    })
    legend(y+h-24)
    return
  }
  if(type==='line'){
    const max=Math.max(...series.flatMap(s=>s.values))||1
    const plotX=x+60,plotY=y+48,plotW=w-80,plotH=h-100
    text(node.name,x,y,w,20,typography.ink,true)
    const step=labels.length>1?plotW/(labels.length-1):plotW
    for(const s of series){
      const points:import('./diagram').PathPoint[]=s.values.map((v,i)=>({x:plotX+i*step,y:plotY+plotH*(1-v/max)}))
      result.push({kind:'rect',id:node.id,x:plotX,y:plotY,w:plotW,h:plotH,color:s.color,path:points,solid:false})
      s.values.forEach((v,i)=>{
        const px=plotX+i*step,py=plotY+plotH*(1-v/max)
        result.push({kind:'rect',id:node.id,x:px-4,y:py-4,w:8,h:8,color:s.color,shape:'circle'})
        if(labelPos!=='none')text(formatValue(v,fmt),px-24,py-22,48,14)
      })
    }
    labels.forEach((label,i)=>text(label,plotX+i*step-30,plotY+plotH+8,60,14))
    legend(y+h-24)
    return
  }
  const stacked=type==='stacked'
  const max=stacked?Math.max(...labels.map((_,i)=>series.reduce((sum,s)=>sum+s.values[i],0)))||1:Math.max(...series.flatMap(s=>s.values))||1
  if(type==='column'){
    const plotX=x+50,plotY=y+48,plotW=w-70,plotH=h-100
    text(node.name,x,y,w,20,typography.ink,true)
    const groupW=plotW/labels.length,barW=groupW*.7/series.length
    labels.forEach((label,i)=>{
      series.forEach((s,j)=>{
        const barH=plotH*s.values[i]/max,bx=plotX+i*groupW+groupW*.15+j*barW,by=plotY+plotH-barH
        result.push({kind:'rect',id:node.id,x:bx,y:by,w:barW-2,h:barH,color:s.color})
        if(labelPos!=='none')text(formatValue(s.values[i],fmt),bx-4,by-20,barW+8,14)
      })
      text(label,plotX+i*groupW,plotY+plotH+8,groupW,14)
    })
    legend(y+h-24)
    return
  }
  const pitch=(h-48)/labels.length
  text(node.name,x,y,w,20,typography.ink,true)
  const labelW=200,barStart=x+labelW+20,barW=w-labelW-120
  labels.forEach((label,i)=>{
    const top=y+48+pitch*(i+.5)
    text(label,x,top-14,labelW,18)
    if(stacked){
      let left=barStart
      for(const s of series){
        const length=barW*s.values[i]/max
        result.push({kind:'rect',id:node.id,x:left,y:top-12,w:length,h:24,color:s.color})
        left+=length
      }
      const total=series.reduce((sum,s)=>sum+s.values[i],0)
      if(labelPos!=='none')text(formatValue(total,fmt),left+8,top-14,90,16)
    }else{
      const barH=Math.min(28,pitch*.7/series.length)
      series.forEach((s,j)=>{
        const length=barW*s.values[i]/max,by=top-14+j*barH
        result.push({kind:'rect',id:node.id,x:barStart,y:by,w:length,h:barH-2,color:s.color})
        if(labelPos!=='none')text(formatValue(s.values[i],fmt),barStart+length+8,by-2,90,16)
      })
    }
  })
  legend(y+h-24)
}
function pieColor(index:number,colors?:string[]){
  const palette=colors?.length?colors:['204A77','3B7DD8','7FB3E0','A8D4F0','5BA08E','8CC5B2','C4A35A','E0C88A']
  return palette[index%palette.length]
}
function arcSlice(cx:number,cy:number,r:number,inner:number,start:number,end:number):{x:number;y:number;w:number;h:number;path:import('./diagram').PathPoint[]}{
  const points:import('./diagram').PathPoint[]=[]
  const arc=(radius:number,from:number,to:number,reverse:boolean)=>{
    const segments=Math.max(1,Math.ceil(Math.abs(to-from)/(Math.PI/2)))
    const step=(to-from)/segments
    for(let i=0;i<segments;i++){
      const a=from+step*i,b=from+step*(i+1),theta=b-a,k=4/3*Math.tan(theta/4)
      const cosA=Math.cos(a),sinA=Math.sin(a),cosB=Math.cos(b),sinB=Math.sin(b)
      if(i===0&&!reverse)points.push({x:cx+radius*cosA,y:cy+radius*sinA})
      points.push({x:cx+radius*cosB,y:cy+radius*sinB,controls:[cx+radius*(cosA-k*sinA),cy+radius*(sinA+k*cosA),cx+radius*(cosB+k*sinB),cy+radius*(sinB-k*cosB)]})
    }
  }
  if(inner>0){
    arc(r,start,end,false)
    points.push({x:cx+inner*Math.cos(end),y:cy+inner*Math.sin(end)})
    arc(inner,end,start,true)
  }else{
    points.push({x:cx,y:cy})
    points.push({x:cx+r*Math.cos(start),y:cy+r*Math.sin(start)})
    arc(r,start,end,false)
  }
  const xs=points.flatMap(p=>[p.x,...(p.controls?[p.controls[0],p.controls[2]]:[])]),ys=points.flatMap(p=>[p.y,...(p.controls?[p.controls[1],p.controls[3]]:[])])
  const minX=Math.min(...xs),minY=Math.min(...ys)
  return {x:minX,y:minY,w:Math.max(...xs)-minX,h:Math.max(...ys)-minY,path:points.map(p=>({...p,x:p.x-minX,y:p.y-minY,controls:p.controls?[p.controls[0]-minX,p.controls[1]-minY,p.controls[2]-minX,p.controls[3]-minY]:undefined}))}
}
export const {palettes,typography,academic:paperStyle,standard}=theme
export function fontFamily(face=typography.font){
  const fallback=face===typography.serif?'"Source Han Serif SC","华文中宋",serif':
    '"思源黑体","Source Han Sans CN","Microsoft YaHei",sans-serif'
  return '"'+face+'",'+fallback
}
export function units(s:string) {
  return Array.from(s).reduce((sum,c)=>sum+(/[^\x00-\x7f]/u.test(c)?1.04:/[MW@%]/.test(c)?.94:/[il.,' ]/.test(c)?.36:.64),0)
}
export function wrap(s:string, width:number, size:number,measure?:(text:string,start:number)=>number) {
  let start=0
  const result:string[]=[]
  let buffer=''
  for(const token of s.match(/\d+(?:\.\d+)?\s?(?:次|个|组|例|页|种|人|年|月|天|秒|%|％)|[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*|./gu)??[]){
    if(buffer && (measure?measure(buffer+token,start):units(buffer+token)*size)>width && !/^[，。；：、？！）》]/.test(token)){
      result.push(buffer.trim())
      start+=buffer.length
      buffer=''
    }
    buffer+=token
  }
  if(buffer.trim()) result.push(buffer.trim())
  return result
}
