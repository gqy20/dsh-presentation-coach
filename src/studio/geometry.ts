import {units,legendLayout,chartFrame,barLabels,lineLabels,linePlot,radialLabels} from './chart-labels'
import {chartDrawing} from './chart-drawing'
import theme from './theme.json'
import type {ChartType,ChartSort,ChartLabelPos,ChartFormat} from './chart-options'
import {chartStyle,labelInk} from './chart-options'
export type Element = {categoryIndex?:number;seriesIndex?:number;role?:string;requestedPt?:number;id?:string;asset?:string;tex?:string;origin?:{field:'title'|'body'|'source';offset:number}} & (
  | {kind:'text';x:number;y:number;w:number;h:number;value:string;size:number;color:string;bold:boolean;align?:'center'|'right';font?:string;tracking?:number;runs?:Run[]}
  | {kind:'rect';stroke?:string;radius?:number;path?:import('./diagram').PathPoint[];solid?:boolean;shape?:'circle'|'diamond'|'square'|'dash';x:number;y:number;w:number;h:number;color:string;
     route?:import('./route').Route;gradient?:{to:string;fromOpacity:number;toOpacity:number};opacity?:number;arrow?:'left'|'right'|'both';vertical?:boolean}
  | {kind:'image';usage?:'resource'|'figure'|'logo'|'icon'|'background'|'title'|'inset'|'illustration';x:number;y:number;w:number;h:number;data:string;svg?:string;crop?:{x:number;y:number;size:number;sizeY:number}}
  | {kind:'chart';ink?:string;story?:import('./chart-story').Story;font?:string;x:number;y:number;w:number;h:number;name:string;labels:string[];series:{name:string;values:number[];color:string}[];chartType?:ChartType;sort?:ChartSort;labelPos?:ChartLabelPos;format?:ChartFormat;digits?:number;gap?:number;grid?:boolean;colors?:string[]}
  | {kind:'table';paddingX?:number;font?:string;score?:number;three?:boolean;x:number;y:number;w:number;h:number;widths:number[];heights:number[];cells:Cell[][];line:string})
export type Cell={lines:string[];runs?:(Run[]|undefined)[];size:number;bold:boolean;color:string;align?:'center'|'right'}
export type Run={text:string;italic?:boolean;doi?:string;bold:boolean;font?:string;color?:string;size?:number;tracking?:number}
export type Drawable=Exclude<Element,{kind:'table'|'chart'}>
export type RectElement=Extract<Drawable,{kind:'rect'}>

// Use the short side as the stroke width. DrawingML's medium triangular ends
// extend three stroke widths along the line and are centered on its axis.
export function arrowPath(node:RectElement){
  const {x,y,w,h,vertical,arrow}=node
  const length=vertical?h:w,width=vertical?w:h
  const start=arrow!=='right',end=arrow!=='left'
  const head=Math.min(width*3,length/(start&&end?2:1))
  const a=start?head:0,b=end?length-head:length
  const point=(t:number,r:number)=>vertical?`${x+w/2+r} ${y+t}`:`${x+t} ${y+h/2+r}`
  return ['M',point(a,-width/2),'L',point(b,-width/2),
    ...(end?[point(b,-1.5*width),point(length,0),point(b,1.5*width)]:[]),
    point(b,width/2),point(a,width/2),
    ...(start?[point(a,1.5*width),point(0,0),point(a,-1.5*width)]:[]),'Z'].join(' ')
}
export function drawables(items:Element[]):Drawable[]{
  const result:Drawable[]=[]
  for(const node of items){
    if(node.kind==='chart'){
      if(node.story){
        const {under,marks,over}=chartDrawing(node)
        result.push(...under,...marks,...over)
        continue
      }
      const {chart,key}=chartFrame(node)
      const start=result.length
      drawChart(chart,result)
      result.push(...key)
      if(node.font)for(let i=start;i<result.length;i++){
        const item=result[i]
        if(item.kind==='text')item.font=node.font
      }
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
  const type=node.chartType??'bar',style=chartStyle(node)
  const {max,step,pos,show,colors,gap,inside}=style
  const text=(value:string,cx:number,cy:number,width:number,size=18,color=(node.ink??typography.ink),bold=false)=>{
    const fitted=Math.min(size,width/Math.max(units(value),1))
    result.push({kind:'text',id:node.id,x:cx-width/2,y:cy-fitted*.7,w:width,h:fitted*1.4,value,size:fitted,color,bold,align:'center'})
  }
  const rect=(left:number,top:number,width:number,height:number,color:string)=>{
    result.push({kind:'rect',id:node.id,x:left,y:top,w:width,h:height,color})
  }
  if(node.name)text(node.name,x+w/2,y+16,w,21,(node.ink??typography.ink),true)
  if(series.length>1){
    const {cols,slot,height}=legendLayout(node)
    series.forEach((s,i)=>{
      const row=Math.floor(i/cols),count=Math.min(cols,series.length-row*cols)
      const left=x+(w-slot*count)/2+i%cols*slot
      const middle=y+h-height+row*30+15
      rect(left,middle-7,14,14,s.color)
      result.at(-1)!.seriesIndex=i
      text(s.name,left+slot/2+8,middle,slot-24,16)
      result.at(-1)!.seriesIndex=i
    })
  }
  if(type==='pie'||type==='donut'){
    const values=series[0].values,total=values.reduce((a,b)=>a+b,0)||1
    const cx=x+w/2,cy=y+h/2+18,r=Math.min(w-180,h-110)/2,inner=type==='donut'?r*.55:0
    const external=radialLabels(node)
    let angle=-Math.PI/2
    const annotations:Drawable[]=[]
    values.forEach((value,i)=>{
      const sweep=value/total*Math.PI*2,end=angle+sweep,color=colors[i]
      result.push({kind:'rect',id:node.id,categoryIndex:i,seriesIndex:0,...arcSlice(cx,cy,r,inner,angle,end),color,solid:true})
      const mid=angle+sweep/2,dist=inside?(inner+r)/2:r+24
      const px=external?x+external[i].x:cx+dist*Math.cos(mid)
      const py=external?y+external[i].y:cy+dist*Math.sin(mid)
      if(show){
        if(external){
          const sign=px<cx?-1:1
          const startX=cx+r*Math.cos(mid),startY=cy+r*Math.sin(mid)
          const endGap=10+Math.min(70,Math.max(units(labels[i]),units(style.display(value/total)))*8.5)
          annotations.push({kind:'rect',id:node.id,categoryIndex:i,seriesIndex:0,color:'72818A',x:startX,y:startY,w:0,h:0,
            path:[{x:0,y:0},{x:px-sign*endGap-startX,y:py-startY}],solid:false})
        }
        const ink=inside&&!external?labelInk(color):(node.ink??typography.ink)
        const width=inside&&!external?r-inner:140
        text(labels[i],px,py-10,width,17,ink)
        text(style.display(value/total),px,py+10,width,17,ink)
        annotations.push(...result.splice(-2).map(item=>({...item,categoryIndex:i,seriesIndex:0})))
      }
      angle=end
    })
    result.push(...annotations)
    return
  }
  const horizontal=type==='bar'||type==='stacked',stacked=type==='stacked'
  const plot=linePlot(node),categoryWidth=plot.left
  const left=x+plot.left,top=y+plot.top,{width,height}=plot
  if(node.grid){
    for(let i=0;i<=Math.round(max/step);i++){
      const v=i*step,ratio=v/max
      const px=left+ratio*width,py=top+(1-ratio)*height
      if(horizontal)rect(px,top,1,height,'D9D9D9')
      else rect(left,py,width,1,'D9D9D9')
      text(style.tick(v),horizontal?px:left-40,horizontal?top+height+18:py,72,14)
    }
  }
  const pitch=(horizontal?height:width)/labels.length
  if(type==='line'){
    const dx=labels.length>1?width/(labels.length-1):0
    const offset=labels.length===1?width/2:0
    const plan=lineLabels(node,max,plot)
    const annotations:Drawable[]=[]
    for(const [j,s] of series.entries()){
      // SVG and PDF both translate paths by the shape origin.
      const points=s.values.map((v,i)=>({x:offset+i*dx,y:height*(1-v/max)}))
      result.push({kind:'rect',id:node.id,x:left,y:top,w:width,h:height,color:s.color,seriesIndex:j,path:points,solid:false})
      points.forEach((p,i)=>{
        const px=left+p.x,py=top+p.y
        result.push({kind:'rect',id:node.id,x:px-4,y:py-4,w:8,h:8,color:s.color,categoryIndex:i,seriesIndex:j,shape:'circle'})
        const label=plan[j][i]
        if(label){
          text(style.display(s.values[i]),x+label.x,y+label.y,label.width,17)
          annotations.push({...result.pop()!,categoryIndex:i,seriesIndex:j})
        }
      })
    }
    result.push(...annotations)
    labels.forEach((label,i)=>{text(label,left+offset+i*dx,top+height+18,pitch,16);result.at(-1)!.categoryIndex=i})
    return
  }
  const count=stacked?1:series.length
  const {show:visible,thickness,size,stride}=barLabels(node,gap,max)
  labels.forEach((label,i)=>{
    const center=(horizontal?top:left)+pitch*(i+.5)
    text(label,horizontal?left-categoryWidth/2:center,horizontal?center:top+height+18,horizontal?categoryWidth-10:pitch,17)
    result.at(-1)!.categoryIndex=i
    let start=left
    series.forEach((s,j)=>{
      const first=result.length
      const value=s.values[i],length=(horizontal?width:height)*value/max
      // PowerPoint lays out horizontal series bottom to top.
      const cross=center+((horizontal?count-1-j:j)-(count-1)/2)*thickness
      const ink=inside?labelInk(s.color):(node.ink??typography.ink)
      const labelText=style.display(value)
      if(horizontal){
        const cy=stacked?center:cross
        rect(start,cy-thickness/2,length,thickness,s.color)
        const labelW=inside?Math.min(82,length):82
        const cx=pos==='ctr'?start+length/2:inside?start+length-labelW/2:start+length+42
        if(visible[j][i])text(labelText,cx,cy,labelW||32,size,ink)
        if(stacked)start+=length
      }else{
        const by=top+height-length
        rect(cross-thickness/2,by,thickness,length,s.color)
        const cy=pos==='ctr'?by+length/2:inside?by+Math.min(15,length/2):by-15
        if(visible[j][i])text(labelText,cross,length?cy:by-15,Math.max(thickness*stride,units(labelText)*size),size,ink)
      }
      for(const item of result.slice(first)){item.categoryIndex=i;item.seriesIndex=j}
    })
  })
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
export const {palettes,academic:paperStyle,standard}=theme
// Use the same platform in the editor, browser workers and native exports.
// Never persist the resolved default into a project's font overrides.
const platform=typeof navigator!=='undefined'&&navigator.platform||(typeof process!=='undefined'?process.platform:'')
export const typography={...theme.typography,font:/^(mac|darwin|iphone|ipad)/i.test(platform)?'PingFang SC':theme.typography.font}
const serifFaces=['Source Han Serif SC','华文中宋','Songti SC','SimSun']
const sansFaces=[typography.font,typography.font==='PingFang SC'?'Microsoft YaHei':'PingFang SC','思源黑体','Source Han Sans CN','Hiragino Sans GB']
export function fontFallbacks(face:string){
  if(face===typography.serif||/Songti|SimSun|Serif|宋体|宋體/i.test(face))return {names:serifFaces,generic:'serif'}
  if(/^(Georgia|Times New Roman)$/i.test(face))return {names:['Times New Roman','Georgia',...serifFaces],generic:'serif'}
  if(/^(Consolas|Menlo|Courier New)$/i.test(face))return {names:['Consolas','Menlo','Courier New',...sansFaces],generic:'monospace'}
  return {names:sansFaces,generic:'sans-serif'}
}
export function fontFamily(face=typography.font){
  const {names,generic}=fontFallbacks(face)
  return [...new Set([face,...names])].map(name=>JSON.stringify(name)).join(',')+','+generic
}
export {units} from './chart-labels'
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
