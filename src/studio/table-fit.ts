import {mixedRuns} from './mixed-fonts'
import {fontFamily,typography,units,type Element,type Cell} from './geometry'
import type {Design,TableAlign} from './design'
import {inlineRuns,richLines} from './table-text'

const cache=new Map<string,number>()
let ctx:CanvasRenderingContext2D|null|undefined
function measure(text:string,size:number,face:string,bold:boolean){
  if(typeof document==='undefined')return units(text)*size
  if(ctx===undefined){
    ctx=document.createElement('canvas').getContext('2d')
    document.fonts?.addEventListener('loadingdone',()=>cache.clear())
  }
  if(!ctx)return units(text)*size
  const font=(bold?'bold ':'')+size+'px '+fontFamily(face)
  const key=font+'\n'+text
  const hit=cache.get(key)
  if(hit!==undefined)return hit
  ctx.font=font
  const width=ctx.measureText(text).width
  if(cache.size>=4096)cache.clear()
  cache.set(key,width)
  return width
}

type Table=Extract<Element,{kind:'table'}>
export function academicTable(rows:string[][],plain:string[][],box:{x:number;y:number;w:number;h:number},
  size:number,accent:string,ink:string,line:string,errors:string[],warnings:string[],alignments:(TableAlign|undefined)[],
  design:Design,ratios?:number[],face:string=typography.font):Table|undefined{
  const t=design.table??{},count=rows[0].length
  if([t.columns,t.cellAlign].some(v=>v&&v.length!==count)){
    errors.push('table.columns 和 cellAlign 的项数须与表格列数一致')
    return
  }
  const px=t.paddingX??10,py=t.paddingY??({compact:8,standard:14,loose:20}[t.density??'standard'])
  const target=t.fontSize?t.fontSize/.75:size
  const columns=plain[0].map((_,j)=>{
    const requested=t.cellAlign?.[j]??alignments[j]??design.cellAlign??'auto'
    if(requested!=='auto')return requested
    const values=plain.slice(1).map(row=>row[j].trim()).filter(s=>s&&!/^(?:[-–—]|N\/?A)$/i.test(s))
    if(values.length&&values.every(s=>/^[+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[Ee][+−-]?\d+)?\s*[%％]?$/.test(s)))return 'right'
    return values.every(s=>units(s)<=4)?'center':'left'
  })
  const bold=(i:number,j:number)=>!i?(t.headerBold??design.headerBold??true):!j&&(t.firstBold??design.firstBold??false)
  const runs=rows.map(row=>row.map(inlineRuns))
  const candidates=typeof t.width==='number'?[t.width]:[55,60,65,70,75,80,85,90]
  for(let font=target;font>=Math.min(target,20);font--){
    // Leave a little room for PowerPoint's font metrics and rounding.
    const natural=plain[0].map((_,j)=>Math.max(font*2,...runs.map((row,i)=>Math.max(
      units(plain[i][j])*font,mixedRuns(plain[i][j],row[j],font,design).reduce((s,r)=>s+measure(r.text,r.size??font,r.font??face,bold(i,j)||r.bold),0)*1.04)))+2*px+4)
    const weights=t.columns??ratios??natural.map(w=>w+font*.6)
    const total=weights.reduce((a,b)=>a+b,0)
    const ideal=Math.min(box.w,Math.max(...natural.map((n,j)=>n*total/weights[j]))*1.2)
    let best:Table|undefined
    for(const percent of candidates){
      const w=percent*12.8,widths=weights.map(v=>w*v/total)
      if(widths.some(v=>v<=2*px))continue
      let overflow=false,wraps=0
      const cells:Cell[][]=rows.map((row,i)=>row.map((value,j)=>{
        const header=t.headerAlign??(t.cellAlign?.[j]!==undefined||alignments[j]?'follow':design.headerAlign??'follow')
        const actual=i===0&&header!=='follow'?header:columns[j]
        const span=widths[j]-2*px
        const rich=richLines(value,span,font)
        const lines=rich.map(l=>l.value)
        const parts=rich.map(l=>mixedRuns(l.value,l.runs,font,design))
        wraps+=Math.max(0,lines.length-1)
        if(parts.some(row=>row.reduce((sum,r)=>
          sum+measure(r.text,r.size??font,r.font??face,bold(i,j)||r.bold),0)>span+.01))overflow=true
        return {lines,runs:parts,bold:bold(i,j),size:font,color:i?ink:accent,align:actual==='left'?undefined:actual}
      }))
      if(overflow)continue
      const content=cells.map(row=>Math.ceil(Math.max(1,...row.map(c=>c.lines.length))*font*1.4))
      const available=(box.h-content.reduce((a,b)=>a+b,0))/(2*rows.length)
      const padding=t.paddingY??Math.min(py,Math.max(4,Math.floor(available)))
      const heights=content.map(v=>Math.max((t.rowHeight??0)/.75,v+2*padding))
      const h=heights.reduce((a,b)=>a+b,0)
      if(h>box.h)continue
      const score=100-Math.abs(w-ideal)/12.8-wraps*12-(target-font)*3-(py-padding)*2
      if(!best||score>best.score!)best={kind:'table',font:face,paddingX:px,score,three:(t.tableStyle??design.tableStyle)!=='rows',
        x:box.x+(box.w-w)/2,y:box.y+(box.h-h)/2,w,h,widths,heights,cells,line}
    }
    if(best){
      best.score=Math.max(0,Math.round(best.score!))
      if(font<target)warnings.push('表格字号已缩至 '+(font*.75).toFixed(1)+' 磅')
      if(best.w>ideal*1.5&&best.w>710)warnings.push('表格横向留白较多，可缩窄表宽')
      if(best.cells.some(row=>row.some(c=>c.lines.length>=3)))warnings.push('表格单元格达到三行，可增加列宽或精简')
      return best
    }
  }
  errors.push('表格超出版面，请调整表宽、行高或拆页')
}
