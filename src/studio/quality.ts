import type {Element} from './geometry'
import type {Sheet} from './layout'
import {pt,scaleOf,type Scale} from './type-scale'
import {spanWidth} from './measure'

type Finding={page:number;code:string;level:'warning'|'suggestion'|'error';element?:string;actual?:number;limit?:number;fix:string}
export function inspectLayout(page:number,items:Element[],policy?:Scale){
  const findings:Finding[]=[]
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
    if(node.kind==='image'&&node.role==='figure'&&Math.min(node.w,node.h)<120)add('SMALL_FIGURE','放大图片或单独展示',pt(Math.min(node.w,node.h)),90)
    if(node.kind!=='text')continue
    const size=pt(node.size)
    if(node.requestedPt&&size<node.requestedPt)add('AUTO_SHRINK','增加文本区域或精简',size,node.requestedPt)
    if(policy&&node.role==='body'&&size<scale.minBody)add('BODY_SMALL','增加正文空间',size,scale.minBody)
    if(policy&&node.role==='caption'&&size<scale.minCaption)add('CAPTION_SMALL','增加图注空间',size,scale.minCaption)
    if(!node.role&&!node.origin)continue
    const w=spanWidth(node.runs??[{text:node.value,bold:node.bold}],node.size,node)
    if(typeof document!=='undefined'&&w>node.w+2)add('TEXT_WIDE','增加文本框宽度',pt(w),pt(node.w))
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
  const match=/^data:image\/(png|jpeg);base64,/.exec(data)
  if(!match)return
  try{
    const raw=atob(data.slice(match[0].length,match[0].length+65536))
    const bytes=new DataView(Uint8Array.from(raw,c=>c.charCodeAt(0)).buffer)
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
    if(n.kind!=='image'||n.role!=='figure')return []
    const pixels=dimensions(n.data)
    const ppi=pixels&&Math.round(96*Math.min(pixels[0]*(n.crop?.size??1)/n.w,pixels[1]*(n.crop?.sizeY??1)/n.h))
    return [{element:n.id,displayPt:[pt(n.w),pt(n.h)],pixels,ppi,...(ppi!==undefined&&ppi<96&&{warning:'LOW_RESOLUTION'})}]
  })
}
