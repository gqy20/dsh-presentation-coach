import {pageTimeline,type Animation} from './animations'
import {bounds} from './elements'
import {barLabels,chartFrame,lineLabels,linePlot} from './chart-labels'
import {chartDrawing} from './chart-drawing'
import {storyStats} from './chart-story'
import {chartStyle} from './chart-options'
import {drawables,units} from './geometry'
import type {Element} from './geometry'
import type {Sheet} from './layout'
import {pt,scaleOf,type Scale} from './type-scale'
import {spanWidth} from './measure'
import {inspectVisual} from './visual-review'
import {inspectDiagram} from './diagram-review'

export type Finding={page:number;code:string;level:'warning'|'suggestion'|'error';element?:string;actual?:number;limit?:number;fix:string}
export function inspectLayout(page:number,items:Element[],policy?:Scale){
  const findings=inspectVisual(page,items)
  findings.push(...inspectDiagram(page,items))
  const scale=scaleOf(policy)
  const text:Extract<Element,{kind:'text'}>[]=[]
  for(const [index,node] of items.entries()){
    const add=(code:string,fix:string,actual?:number,limit?:number,level:Finding['level']='warning')=>{
      findings.push({page,element:node.id??String(index),code,level,actual,limit,fix})
    }
    if(node.x< -1||node.y< -1||node.x+node.w>1281||node.y+node.h>721)add('OUTSIDE_PAGE','调整元素位置或尺寸')
    if(node.kind==='table'){
      const clipped=node.cells.some((row,i)=>row.some((cell,j)=>
        cell.lines.length*cell.size*1.4>node.heights[i]+2||
        cell.lines.some((value,k)=>spanWidth(cell.runs?.[k]??[{text:value,bold:cell.bold}],cell.size,{font:node.font,bold:cell.bold})>node.widths[j]-2*(node.paddingX??10)+2)))
      if(clipped)add('TABLE_CLIP','检查单元格宽度与行高',undefined,undefined,'suggestion')
    }
    if(node.kind==='table'&&policy){
      const size=pt(Math.min(...node.cells.flat().map(c=>c.size)))
      if(size<scale.minTable)add('TABLE_SMALL','调整列宽或拆表',size,scale.minTable)
    }
    if(node.kind==='chart'){
      const {chart}=chartFrame(node)
      const style=chartStyle(chart)
      if(style.show){
        const raw=chart.series.flatMap(s=>s.values)
        const total=raw.reduce((sum,v)=>sum+v,0)
        const values=chart.chartType==='pie'||chart.chartType==='donut'?raw.map(v=>v/(total||1)):raw
        const lost=new Set(values).size-new Set(values.map(style.display)).size
        const zeros=values.filter(v=>v!==0&&style.display(v)===style.display(0)).length
        if(lost||zeros)add('CHART_PRECISION','不同数值显示相同或非零值显示为零，请增加小数位或改用科学计数',Math.max(lost,zeros),0)
      }
      if(!node.story&&chart.labelPos!=='none'&&chart.chartType!=='pie'&&chart.chartType!=='donut'){
        const {max,gap}=style
        const plan=chart.chartType==='line'?lineLabels(chart,max,linePlot(chart)):barLabels(chart,gap,max).show
        const skipped=plan.flat().filter(p=>!p).length
        const missing=plan.filter(row=>!row.some(Boolean)).length
        if(skipped)add('CHART_LABEL_DENSITY','空间不足，已精简数值标签。拆分系列可显示更多数值',skipped,0,'suggestion')
        if(missing)add('CHART_SERIES_UNLABELED','部分系列没有可见数值，请拆图或改用表格',missing,0)
      }
      const drawing=drawables([node])
      const smallest=Math.min(...drawing.map(item=>item.kind==='text'&&item.value?pt(item.size):Infinity))
      if(smallest<10.5)add('CHART_TEXT_SMALL','类别名或图例过长，请缩短名称或拆图',smallest,10.5)
      const labels=drawing.flatMap(item=>{
        if(item.kind!=='text'||!item.value)return []
        const width=Math.min(item.w,units(item.value)*item.size)
        return [{x:item.x+(item.align==='center'?(item.w-width)/2:item.align==='right'?item.w-width:0),y:item.y,w:width,h:item.size}]
      })
      const collisions=labels.filter((a,i)=>labels.slice(0,i).some(b=>
        Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>2&&
        Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>2))
      if(collisions.length)add('CHART_LABEL_OVERLAP','检查图表文字重叠，减少系列、拆图或隐藏数据标签',collisions.length,0)
    }
    if(node.kind==='image'&&node.usage==='illustration'&&Math.min(node.w,node.h)<120)add('SMALL_ILLUSTRATION','检查卡片配图中的细节是否可辨',pt(Math.min(node.w,node.h)),90,'suggestion')
    if(node.kind==='image'&&node.usage==='resource'&&Math.min(node.w,node.h)<120)add('SMALL_RESOURCE','核对资源图中的小字，必要时补充图注',pt(Math.min(node.w,node.h)),90,'suggestion')
    if(node.kind==='image'&&(node.usage??node.role)==='figure'&&Math.min(node.w,node.h)<120)add('SMALL_FIGURE','放大图片或单独展示',pt(Math.min(node.w,node.h)),90)
    if(node.kind!=='text')continue
    const size=pt(node.size)
    if(node.requestedPt&&size<node.requestedPt)add('AUTO_SHRINK','增加文本区域或精简',size,node.requestedPt)
    if(policy&&node.role==='body'&&size<scale.minBody)add('BODY_SMALL','增加正文空间',size,scale.minBody)
    if(policy&&node.role==='caption'&&size<scale.minCaption)add('CAPTION_SMALL','增加图注空间',size,scale.minCaption)
    const canvas=node.id?.startsWith('text-canvas-')
    if(!node.role&&!node.origin&&!canvas)continue
    const w=spanWidth(node.runs??[{text:node.value,bold:node.bold}],node.size,node)
    if(typeof document!=='undefined'&&w>node.w+2)add('TEXT_WIDE','加宽文本框、减小字距或缩小字号',pt(w),pt(node.w))
    if(canvas&&node.size>node.h+2)add('TEXT_TALL','增加文本框高度或缩小字号',size,pt(node.h))
    // A centered conclusion may share empty box space with the page number.
    const x=node.x+(node.w-w)*(node.align==='center'?.5:node.align==='right'?1:0)
    const previous=text.at(-1)
    if(node.role==='body'&&previous?.role==='body'&&node.y-previous.y<previous.h*1.2&&previous.value.length>6&&Math.abs(previous.x-node.x)<1&&
      /^[一-鿿。！？]{1,2}$/u.test(node.value))add('SHORT_LINE','调整断句',undefined,undefined,'suggestion')
    if(text.some(t=>Math.min(t.x+t.w,x+w)-Math.max(t.x,x)>4&&
      Math.min(t.y+t.h,node.y+node.h)-Math.max(t.y,node.y)>Math.min(t.h,node.h)*.25))
      add('TEXT_INTERSECTION','核对相邻文本框位置',undefined,undefined,'suggestion')
    text.push({...node,x,w})
  }
  return findings
}

export function styleReport(pages:number[],get:(index:number)=>Sheet){
  const counts=new Map<string,Set<number>>(),issues:Finding[]=[]
  for(const page of pages){
    const sheet=get(page-1)
    issues.push(...sheet.findings)
    for(const error of sheet.errors)issues.push({page,level:'error',code:sheet.problems.get(error)?.code??'LAYOUT_INVALID',fix:error})
    if(sheet.mathPending)issues.push({page,level:'warning',code:'MATH_PENDING',fix:'等待公式渲染'})
    for(const n of sheet.items){
      const key=n.kind==='text'?(n.role??'other')+':'+pt(n.size):n.kind==='table'?'table:'+pt(n.cells[0][0].size):undefined
      if(!key)continue
      if(!counts.has(key))counts.set(key,new Set())
      counts.get(key)!.add(page)
    }
  }
  const distribution=Object.fromEntries([...counts].map(([key,set])=>[key,set.size]))
  return {pages:pages.length,unit:'pt',distribution,totalIssues:issues.length,issues:issues.slice(0,20)}
}

// Decode just the header. No disk access, external URLs or image bytes in reports.
function dimensions(data:string){
  const match=/^data:image\/(png|jpeg|gif);base64,/.exec(data)
  if(!match)return
  try{
    const raw=atob(data.slice(match[0].length,match[0].length+65536))
    const bytes=new DataView(Uint8Array.from(raw,c=>c.charCodeAt(0)).buffer)
    if(match[1]==='gif')return [bytes.getUint16(6,true),bytes.getUint16(8,true)]
    if(match[1]==='png'&&bytes.getUint32(0)===0x89504e47)return [bytes.getUint32(16),bytes.getUint32(20)]
    if(bytes.getUint16(0)!==0xffd8)return
    for(let pos=2;pos+9<bytes.byteLength&&bytes.getUint8(pos)===255;){
      const tag=bytes.getUint8(pos+1)
      if(tag>=192&&tag<=195)return [bytes.getUint16(pos+7),bytes.getUint16(pos+5)]
      pos+=2+bytes.getUint16(pos+2)
    }
  }catch{return}
}
export function imageReport(items:Element[]){
  return items.flatMap(n=>{
    if(n.kind!=='image'||!['figure','resource','inset','illustration'].includes(n.usage??n.role??''))return []
    const pixels=dimensions(n.data)
    const ppi=pixels&&Math.round(96*Math.min(pixels[0]*(n.crop?.size??1)/n.w,pixels[1]*(n.crop?.sizeY??1)/n.h))
    return [{element:n.id,usage:n.usage??n.role,displayPt:[pt(n.w),pt(n.h)],pixels,ppi,...(ppi!==undefined&&ppi<96&&{warning:'LOW_RESOLUTION'})}]
  })
}

export function elementReport(items:Element[],animations:Animation[],offset:number){
  const elements=items.slice(offset,offset+60).map(item=>({
    id:item.id,kind:item.kind,role:item.role,...bounds(item),
    ...(item.kind==='text'&&{text:item.value.slice(0,160),size:item.size,font:item.font,align:item.align??'left',bold:!!item.bold}),
    ...((item.kind==='text'||item.kind==='rect')&&{color:item.color}),
    ...(item.kind==='chart'&&{chartType:item.chartType,labels:item.labels,series:item.series,font:item.font,...(item.story&&{insight:chartDrawing(item).summary,statistics:storyStats(item)})}),
    ...(item.kind==='table'&&{rows:item.cells.length,columns:item.widths.length})
  }))
  return {total:items.length,elements,nextOffset:offset+60<items.length?offset+60:undefined,
    timeline:offset===0?pageTimeline(animations,items):undefined}
}
