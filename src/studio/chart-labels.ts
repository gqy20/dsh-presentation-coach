import {formatValue} from './chart-options'
import type {Element} from './geometry'

type Chart=Extract<Element,{kind:'chart'}>
type Point={x:number;y:number}
type Label=Point&{width:number;position:'t'|'b'|'l'|'r'}
type Plot={left:number;top:number;width:number;height:number}

// Positions are relative to the chart box, shared by SVG, PDF and native PPTX labels.
export function lineLabels(node:Chart,max:number,plot:Plot){
  const {left,top,width,height}=plot
  const marks=node.series.map(s=>s.values.map((value,i)=>({
    x:left+width*(node.labels.length===1?.5:i/(node.labels.length-1)),
    y:top+height*(1-value/max),value
  })))
  const placed:Label[]=[]
  const points=marks.flat()
  const plan=marks.map(row=>row.map(()=>undefined as Label|undefined))
  if(node.labelPos==='none')return plan
  for(let i=0;i<node.labels.length;i++){
    // Put the higher series above and the lower series below when values nearly coincide.
    const order=marks.map((row,j)=>({...row[i],j})).sort((a,b)=>a.y-b.y)
    for(const p of order){
      const w=Math.min(100,Math.max(24,formatValue(p.value,node.format).length*11+6))
      const candidates:Label[]=[
        {x:p.x,y:p.y-19,width:w,position:'t'},
        {x:p.x,y:p.y+19,width:w,position:'b'},
        {x:p.x-w/2-10,y:p.y,width:w,position:'l'},
        {x:p.x+w/2+10,y:p.y,width:w,position:'r'}
      ]
      const fit=candidates.find(c=>c.x-w/2>=0&&c.x+w/2<=node.w&&c.y>=38&&c.y<=top+height+1&&
        !points.some(m=>Math.abs(c.x-m.x)<w/2+6&&Math.abs(c.y-m.y)<15)&&
        !placed.some(q=>Math.abs(c.x-q.x)<(w+q.width)/2+4&&Math.abs(c.y-q.y)<25))
      if(fit){placed.push(fit);plan[p.j][i]=fit}
    }
  }
  return plan
}

export function linePlot(node:Chart){
  const left=node.grid?80:38
  return {left,top:62,width:node.w-left-38,height:node.h-(node.series.length>1?134:104)}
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
    const gap=Math.min(64,(h-108)/Math.max(1,side.length-1))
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
