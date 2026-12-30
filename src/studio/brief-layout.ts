import {units,wrap,type Element} from './geometry'
import {lines,type Page} from './model'
import type {systemFor} from './systems'

type System=NonNullable<ReturnType<typeof systemFor>>

// An editorial plate built from native closed contours. It is decoration, not a data plot.
function contours(items:Element[],s:System){
  const x=712,y=81,w=1280-s.margin-x,h=516
  for(let layer=0;layer<25;layer++){
    const u=layer/24
    const points=Array.from({length:100},(_,i)=>{
      const t=2*Math.PI*i/100
      const r=(1-.91*u)*(.85+.08*Math.sin(3*t+u)+.05*Math.sin(5*t-1.5*u)+.04*Math.cos(2*t))
      return {x:w*(.5+.11*u+.48*r*Math.cos(t)),y:h*(.5-.14*u+.49*r*Math.sin(t)-.075*r*Math.cos(t))}
    })
    const solid=layer===24
    const highlight=layer>=20
    items.push({kind:'rect',role:highlight?'contourHighlight':'contour',x,y,w,h,
      color:highlight?s.palette.highlight:s.palette.accent,solid,path:[...points,points[0]]})
  }
}

export function briefEnds(page:Page,kind:'cover'|'closing',s:System,items:Element[],errors:string[]){
  const body=lines(page),left=s.margin,width=1280-left*2,p=s.palette
  const rule=(y:number)=>items.push({kind:'rect',role:'rule',x:left,y,w:width,h:1.5,color:p.divider})
  function words(value:string,x:number,y:number,w:number,base:number,limit:number,role:string,bold=false){
    // Use the same width allowance when fitting and wrapping. If only a few
    // characters would spill, keep the phrase intact at a slightly smaller size.
    const fit=Math.floor(w/(units(value)+.8))
    let size=fit>=base*.82?Math.min(base,fit):base
    let rows=wrap(value,w-size*.6,size)
    while((rows.length>limit||rows.some(row=>units(row)*size>w))&&size>Math.max(19,base*.65)){
      size-=1
      rows=wrap(value,w-size*.6,size)
    }
    if(rows.length>limit||rows.some(row=>units(row)*size>w))errors.push('简报文字超过版心，请缩短标题或拆分正文')
    if(rows.length===2&&units(rows[1])<units(rows[0])*.45){
      const split=Array.from(value.matchAll(/[，、。！？；：]|\s/gu),m=>m.index!+1)
        .map(at=>[value.slice(0,at).trim(),value.slice(at).trim()])
        .filter(pair=>pair.every(v=>v&&units(v)*size<=w-size*.6))
        .sort(([a,b],[c,d])=>Math.abs(units(a)-units(b))-Math.abs(units(c)-units(d)))[0]
      if(split)rows=split
    }
    for(const [i,line] of rows.entries()){
      items.push({kind:'text',role,value:line,x,y:y+i*size*1.32,w,h:size*1.3,size,bold,
        font:role==='title'?s.display:page.font,color:p.text})
    }
    return rows.length*size*1.32
  }
  if(kind==='cover'){
    const w=686-left
    const size=Math.min(84,Math.max(52,Math.floor(w/(units(page.title)+.8))))
    const titleHeight=words(page.title,left,168,w,size,2,'title',true)
    const top=168+titleHeight+37
    items.push({kind:'rect',role:'accent',x:left,y:top-15,w:65,h:5,color:p.accent})
    let y=top+18
    for(const line of body)y+=words(line,left,y,w,27,3,'secondary')+9
    if(y>637)errors.push('简报封面副标题过长，请精简到一至两行')
    contours(items,s)
    return
  }
  const rows=body.map(line=>line.replace(/^(?:[-*•]\s+|[左右](?:栏|侧)?[：:]\s*)/,''))
  if(!rows.length||rows.length>4){errors.push('简报末页需 1–4 行判断与建议');return}
  words(page.title,left,55,width,49,2,'title',true)
  const start=196,pitch=410/rows.length
  const labelWidth=Math.min(226,Math.max(96,...rows.map(row=>Math.ceil(units(row.match(/^([^：:]{1,12})[：:]/)?.[1]??'')*28)+20)))
  for(const [i,line] of rows.entries()){
    const match=line.match(/^([^：:]{1,12})[：:]\s*(.+)$/)
    const top=start+i*pitch
    rule(top)
    words(String(i+1).padStart(2,'0'),left,top+23,67,22,1,'index',true)
    if(match)words(match[1],left+84,top+20,labelWidth,28,2,'heading',true)
    const offset=match?112+labelWidth:84
    const h=words(match?.[2]??line,left+offset,top+20,width-offset,28,Math.max(1,Math.floor((pitch-24)/30)),'body')
    if(h>pitch-21)errors.push('简报末页第 '+(i+1)+' 行过长，请保留一句话')
  }
  rule(start+410)
}
