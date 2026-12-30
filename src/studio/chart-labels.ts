import {chartStyle} from './chart-options'
import type {Element} from './geometry'

type Chart=Extract<Element,{kind:'chart'}>
export function units(s:string) {
  return Array.from(s).reduce((sum,c)=>sum+(/[^\x00-\x7f]/u.test(c)?1.04:/[MW@%]/.test(c)?.94:/[il.,' ]/.test(c)?.36:.64),0)
}

type KeyRow=Extract<Element,{kind:'text'}>
// Prefer word boundaries for scientific names. Long uninterrupted identifiers
// can still wrap without losing their suffix or splitting a Unicode code point.
function keyLines(value:string,limit:number){
  const rows:string[]=[]
  let line=''
  for(const token of value.match(/[a-zA-Z0-9._-]+|./gu)??[]){
    for(const part of units(token)>limit?Array.from(token):[token]){
      if(line&&units(line+part)>limit){rows.push(line.trim());line=''}
      line+=part
    }
  }
  if(line.trim())rows.push(line.trim())
  return rows.length?rows:['']
}

export function chartFrame(source:Chart){
  const {series,w,h,labels,chartType:type='bar'}=source
  const horizontal=type==='bar'||type==='stacked'
  const radial=type==='pie'||type==='donut'
  const maxUnits=Math.max(...labels.map(units))
  const available=horizontal?w*.42:radial?100:(w-120)/labels.length
  const indexed=maxUnits*16>available
  // Do not repeat a long list of series names above the legend.
  const redundant=series.length>1&&source.name===series.map(s=>s.name).join(' / ')
  const title=redundant&&units(source.name)*21>w*.65?'':source.name
  const key:KeyRow[]=[]
  const panel=indexed?Math.min(w*.48,Math.max(w*.32,maxUnits*16+74)):0
  if(indexed){
    const width=panel-58
    let size=Math.min(17,width/maxUnits)
    let lines=labels.map(label=>[label])
    if(size<14){
      // Fit whole rows into the available height before considering smaller type.
      for(const candidate of [16,15,14]){
        const wrapped=labels.map(label=>keyLines(label,width/candidate))
        if(wrapped.flat().length*candidate*1.35+labels.length*4<=h-12){
          size=candidate
          lines=wrapped
          break
        }
      }
    }
    const lineH=size*1.35
    const used=lines.flat().length*lineH
    const spacing=Math.min(50-lineH,(h-12-used)/labels.length)
    const x=source.x+w-panel
    let y=source.y+(h-used-spacing*(labels.length-1))/2
    const common={kind:'text' as const,id:source.id,h:lineH,size}
    lines.forEach((rows,i)=>{
      key.push({...common,categoryIndex:i,x:x+4,y,w:38,value:String(i+1),bold:true,color:source.ink??'356887',align:'right'})
      for(const value of rows){
        key.push({...common,categoryIndex:i,x:x+52,y,w:panel-54,value,bold:false,color:source.ink??'192E33'})
        y+=lineH
      }
      y+=spacing
    })
  }
  const chart={...source,name:title,w:w-panel,labels:indexed?labels.map((_,i)=>String(i+1)):labels}
  return {chart,key}
}

export function legendLayout(node:Chart){
  const count=node.series.length
  const target=Math.max(...node.series.map(s=>units(s.name)*16))+42
  const cols=Math.min(count,Math.max(Math.ceil(count/Math.max(1,Math.floor(node.h/90))),Math.floor(node.w/target)))
  const rows=count>1?Math.ceil(count/cols):0
  return {cols,rows,slot:Math.min(target,node.w/cols),height:rows*30}
}

export function barLabels(node:Chart,gap:number,max:number){
  const plot=linePlot(node),column=node.chartType==='column',stacked=node.chartType==='stacked'
  const count=stacked?1:node.series.length
  const pitch=(column?plot.width:plot.height)/node.labels.length
  const thickness=pitch/(count+gap/100)
  const {display}=chartStyle(node)
  const longest=Math.max(...node.series.flatMap(s=>s.values.map(v=>units(display(v)))))
  const required=column?longest*14+16:24
  const stride=Math.min(count,Math.max(1,Math.ceil(required/thickness)))
  const size=thickness<required*1.45||stacked?14:18
  const show=node.series.map(s=>s.values.map(()=>false))
  const coverage=node.series.map(()=>0)
  const occupied:number[]=[]
  for(let i=0;i<node.labels.length&&node.labelPos!=='none';i++){
    const order=node.series.map((_,j)=>j).sort((a,b)=>coverage[a]-coverage[b]||a-b)
    for(const j of order){
      const v=node.series[j].values[i]
      const inside=stacked||node.labelPos==='ctr'||node.labelPos==='inEnd'
      const length=(column?plot.height:plot.width)*v/max
      if(inside&&length<(column?size*1.3:units(display(v))*size+5))continue
      const center=pitch*(i+.5)+((column?j:count-1-j)-(count-1)/2)*thickness
      if(!stacked&&occupied.some(other=>Math.abs(center-other)<required))continue
      show[j][i]=true
      coverage[j]++
      occupied.push(center)
    }
  }
  return {show,thickness,size,stride}
}

type Point={x:number;y:number}
type Label=Point&{width:number;position:'t'|'b'|'l'|'r'}
type Plot={left:number;top:number;width:number;height:number}

// Positions are relative to the chart box, shared by SVG, PDF and native PPTX labels.
export function lineLabels(node:Chart,max:number,plot:Plot){
  const {left,top,width,height}=plot
  const {display}=chartStyle(node)
  const marks=node.series.map(s=>s.values.map((value,i)=>({
    x:left+width*(node.labels.length===1?.5:i/(node.labels.length-1)),
    y:top+height*(1-value/max),value
  })))
  const placed:Label[]=[]
  const points=marks.flat()
  const plan=marks.map(row=>row.map(()=>undefined as Label|undefined))
  if(node.labelPos==='none')return plan
  const coverage=node.series.map(()=>0)
  for(let i=0;i<node.labels.length;i++){
    // Put the higher series above and the lower series below when values nearly coincide.
    const order=marks.map((row,j)=>({...row[i],j})).sort((a,b)=>coverage[a.j]-coverage[b.j]||a.y-b.y)
    for(const p of order){
      const w=Math.min(100,Math.max(24,display(p.value).length*11+6))
      const candidates:Label[]=[
        {x:p.x,y:p.y-19,width:w,position:'t'},
        {x:p.x,y:p.y+19,width:w,position:'b'},
        {x:p.x-w/2-10,y:p.y,width:w,position:'l'},
        {x:p.x+w/2+10,y:p.y,width:w,position:'r'}
      ]
      const fit=candidates.find(c=>c.x-w/2>=0&&c.x+w/2<=node.w&&c.y>=38&&c.y<=top+height+1&&
        !points.some(m=>Math.abs(c.x-m.x)<w/2+6&&Math.abs(c.y-m.y)<15)&&
        !placed.some(q=>Math.abs(c.x-q.x)<(w+q.width)/2+4&&Math.abs(c.y-q.y)<25))
      if(fit){coverage[p.j]++;placed.push(fit);plan[p.j][i]=fit}
    }
  }
  return plan
}

export function linePlot(node:Chart){
  const horizontal=!node.chartType||node.chartType==='bar'||node.chartType==='stacked'
  const left=horizontal?Math.min(node.w*.48,Math.max(...node.labels.map(label=>units(label)*17))+22):node.grid?80:38
  const top=node.name?62:34
  return {left,top,width:node.w-left-(horizontal?32:38),height:node.h-top-42-legendLayout(node).height}
}

// Move a crowded ring to two ordered columns. Preserve angular order on each
// side so that the connectors do not cross. Values and categories stay paired.
export function radialLabels(node:Chart){
  if(node.labelPos==='none')return
  const values=node.series[0].values,total=values.reduce((sum,v)=>sum+v,0)
  if(!total)return
  let angle=-Math.PI/2
  const anchors=values.map((v,index)=>{
    const half=Math.PI*v/total,mid=angle+half
    angle+=2*half
    return {index,dx:Math.cos(mid),dy:Math.sin(mid)}
  })
  const {w,h}=node
  const radius=Math.min(w-180,h-110)/2
  const dist=node.chartType==='donut'?radius*.775:radius+24
  if(!values.some(v=>v/total<.1)&&!anchors.some((a,i)=>anchors.slice(0,i).some(b=>
    Math.abs(a.dx-b.dx)*dist<124&&Math.abs(a.dy-b.dy)*dist<50)))return
  const result:Point[]=[]
  for(const sign of [-1,1]){
    const side=anchors.filter(a=>(a.dx<0?-1:1)===sign).sort((a,b)=>a.dy-b.dy)
    const gap=Math.min(78,(h-108)/Math.max(1,side.length-1))
    let previous=68-gap
    for(const [i,a] of side.entries()){
      const limit=h-40-gap*(side.length-1-i)
      const y=Math.min(limit,Math.max(previous+gap,h/2+18+radius*a.dy))
      result[a.index]={x:w*(sign<0?.17:.83),y}
      previous=y
    }
  }
  return result
}
