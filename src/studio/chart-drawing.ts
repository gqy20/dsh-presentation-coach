import type {Drawable} from './geometry'
import {units} from './chart-labels'
import {formatValue,precision} from './chart-options'
import {storyStats,type Chart} from './chart-story'

function scale(values:number[],zero=false){
  let low=Math.min(...values),high=Math.max(...values)
  if(zero){low=Math.min(low,0);high=Math.max(high,0)}
  const extent=high-low||Math.abs(high)||1
  const base=10**Math.max(-305,Math.floor(Math.log10(extent/5)))
  const step=([1,2,2.5,5,10].find(v=>v*base>=extent/5)??10)*base
  const min=Math.floor((low-(zero&&low===0?0:extent*.08))/step)*step
  const max=Math.ceil((high+(zero&&high===0&&low<0?0:extent*.1))/step)*step
  const ticks=Array.from({length:Math.min(12,Math.round((max-min)/step)+1)},(_,i)=>Number((min+i*step).toPrecision(12)))
  return {min,max,step,ticks}
}
type Point=[number,number]
export function chartDrawing(n:Chart){
  const {labels,series,story:o,chartType:t}=n
  const p=o!.palette,{focus,mode,metric,gaps,interval,delta,cumulative}=storyStats(n)
  const count=labels.length,[a,b,c]=series,show=n.labelPos!=='none'
  const dumb=t==='dumbbell',slope=t==='slope',xy=t==='scatter'||t==='bubble',water=t==='waterfall'
  const columns=t==='column'||t==='combo'||water,between=columns||count===1
  const paired=dumb||slope,band=t==='difference'||t==='confidence'
  const colored=series.map(s=>s.color)
  const primary=colored[0],secondary=colored[1]??p.highlight
  const single=t==='error'||t==='confidence'||xy||water
  const lower=t==='error'?a.values.map((v,i)=>v-b.values[i]):t==='confidence'?b.values:[]
  const upper=t==='error'?a.values.map((v,i)=>v+b.values[i]):t==='confidence'?c.values:[]
  const values=water?cumulative:xy?b.values:lower.length?[...lower,...upper]:series.flatMap(s=>s.values)
  const axis=scale(o!.reference===undefined?values:[...values,o!.reference],columns)
  const horizontal=xy?scale(a.values):dumb?axis:undefined
  const descending=slope&&o!.intent==='rank'
  const x=n.x+(dumb?186:slope?235:86),right=n.x+n.w-(slope?235:dumb?128:58)
  const y=n.y+88,bottom=n.y+n.h-50,w=right-x,h=bottom-y
  const plot={x,y,w,h}
  const frac=(v:number,s:ReturnType<typeof scale>)=>(v-s.min)/(s.max-s.min||1)
  const X=(i:number)=>x+w*(between?(i+.5)/count:i/(count-1))
  const H=(v:number)=>x+w*frac(v,horizontal!)
  const Y=(v:number)=>descending?y+h*frac(v,axis):bottom-h*frac(v,axis)
  const row=(i:number)=>y+h*(i+.5)/count
  const under:Drawable[]=[],marks:Drawable[]=[],over:Drawable[]=[]
  const rect=(out:Drawable[],left:number,top:number,width:number,height:number,color:string,i?:number,j?:number)=>{
    out.push({kind:'rect',x:left,y:top,w:width,h:height,color,id:n.id,categoryIndex:i,seriesIndex:j})
  }
  const path=(out:Drawable[],pts:Point[],color:string,solid=false,i?:number,j?:number)=>{
    const left=Math.min(...pts.map(v=>v[0])),top=Math.min(...pts.map(v=>v[1]))
    out.push({kind:'rect',x:left,y:top,w:Math.max(1,...pts.map(v=>v[0]-left)),h:Math.max(1,...pts.map(v=>v[1]-top)),
      path:pts.map(([x,y])=>({x:x-left,y:y-top})),solid,color,id:n.id,categoryIndex:i,seriesIndex:j})
  }
  const dot=(cx:number,cy:number,r:number,color:string,i:number,j:number)=>{
    marks.push({kind:'rect',shape:'circle',x:cx-r,y:cy-r,w:2*r,h:2*r,color,stroke:p.background,id:n.id,categoryIndex:i,seriesIndex:j})
  }
  function text(value:string,left:number,cy:number,width:number,color=p.secondary,size=18,align?:'center'|'right',bold=false,i?:number,j?:number){
    if(!value)return
    size=Math.min(size,Math.max(10,Math.floor(width/Math.max(1,units(value)))))
    over.push({kind:'text',x:left,y:cy-size*.68,w:width,h:size*1.36,value,color,size,align,bold,font:n.font,id:n.id,categoryIndex:i,seriesIndex:j})
  }
  const plan=precision([...values,...gaps,...(delta===undefined?[]:[delta]),...(water?a.values:[])],n.format,n.digits)
  const fmt=(v:number)=>formatValue(v,n.format,n.digits,plan)
  const unit=o!.unit??''
  const ticks=(v:number)=>formatValue(v,n.format)
  const seriesNames=xy?[a.name+' × '+b.name+(t==='bubble'?'   ·   气泡大小 '+c.name:'')]:single?[a.name+(t==='error'?' ± '+b.name:t==='confidence'?'  ·  '+b.name+' – '+c.name:'')]:series.map(s=>s.name)
  const heads=seriesNames.map((name,j)=>name+(j===seriesNames.length-1&&unit?'  ('+unit+')':''))
  const maxLegend=n.w*(focus<0&&!interval?1:.6)
  let cursor=n.x
  for(const [j,name] of heads.entries()){
    const width=Math.max(36,Math.min(maxLegend/heads.length,units(name)*20+54))
    rect(over,cursor,n.y+17,18,5,colored[j],undefined,j)
    text(name,cursor+26,n.y+19,width-34,p.text,19,undefined,false,undefined,j)
    cursor+=width
  }
  let summary=''
  const focusStart=over.length
  if(interval&&delta!==undefined){
    const [s,e]=interval
    summary=(mode==='gap'?'差值  ':'')+labels[s]+' → '+labels[e]+'    '+(delta>0?'+':'')+fmt(delta)+unit
    if(mode==='peak'&&s===focus&&t==='column'){
      const end=metric[e]
      summary=fmt(metric[s])+unit+' → '+fmt(end)+unit+'    '+(delta>0?'+':'')+fmt(delta)+unit
    }
    if(dumb)rect(under,x,row(s)-h/count*.46,w,row(e)-row(s)+h/count*.92,p.surface)
    else if(!xy&&!slope){
      const start=X(s),end=X(e)
      rect(under,start,y,end-start,h,p.surface)
      rect(over,start,y-18,end-start,2,primary)
      for(const at of [start,end])rect(over,at-1,y-18,2,10,primary)
    }
  }else if(focus>=0){
    const gap=mode==='gap'
    summary=labels[focus]+'   '+(gap?'差值 ':mode==='peak'?'峰值 ':water?'累计 ':'')+fmt(gap?gaps[focus]:metric[focus])+unit
  }
  if(summary)text(summary,n.x+n.w*.61,n.y+18,n.w*.39,primary,30,'right',true,focus,0)
  for(const item of over.slice(focusStart))item.role='chartFocus'
  if(!dumb&&!slope){
    for(const tick of axis.ticks){
      const at=Y(tick)
      if(n.grid!==false||tick===0)rect(under,x,at,w,tick===0?1.8:1,p.divider)
      text(ticks(tick),n.x,at,x-n.x-20,p.secondary,17,'right')
    }
  }
  if(horizontal){
    for(const v of horizontal.ticks){
      if(n.grid!==false)rect(under,H(v),y,1,h,p.divider)
      text(dumb?ticks(v):formatValue(v),H(v)-50,bottom+28,100,p.secondary,17,'center')
    }
  }else if(!slope){
    const stride=Math.max(1,Math.ceil(Math.max(...labels.map(units))*16/(w/count)))
    labels.forEach((name,i)=>{
      if(i%stride&&i!==focus||focus>=0&&i!==focus&&Math.abs(i-focus)<stride)return
      const width=Math.min(w/count*stride,2*Math.min(X(i)-n.x,n.x+n.w-X(i))-4)
      text(name,X(i)-width/2,bottom+28,width,i===focus?primary:p.secondary,18,'center',i===focus,i)
    })
  }
  if(o!.reference!==undefined){
    const ref=o!.reference
    if(dumb)rect(over,H(ref)-1,y,2,h,p.highlight)
    else rect(over,x,Y(ref)-1,w,2,p.highlight)
    text('参考 '+ticks(ref)+unit,dumb?H(ref)-58:right-128,dumb?y-16:Y(ref)-14,dumb?116:128,p.highlight,16,dumb?'center':'right',true)
  }
  const bandLow=t==='difference'?a.values.map((v,i)=>Math.min(v,b.values[i])):lower
  const bandHigh=t==='difference'?a.values.map((v,i)=>Math.max(v,b.values[i])):upper
  const nativeBand=band&&bandLow.every(v=>v>=0)&&(t!=='difference'||a.values.every((v,i)=>v>=b.values[i])||a.values.every((v,i)=>v<=b.values[i]))
  if(band){
    const u=t==='difference'?a.values:upper,l=t==='difference'?b.values:lower
    for(let i=1;i<count;i++){
      const a0:Point=[X(i-1),Y(u[i-1])],a1:Point=[X(i),Y(u[i])]
      const b0:Point=[X(i-1),Y(l[i-1])],b1:Point=[X(i),Y(l[i])]
      const d0=u[i-1]-l[i-1],d1=u[i]-l[i]
      if(d0*d1<0){
        const f=d0/(d0-d1),mid:Point=[a0[0]+f*(a1[0]-a0[0]),a0[1]+f*(a1[1]-a0[1])]
        path(under,[a0,mid,b0],p.divider,true,i,0)
        path(under,[mid,a1,b1],p.divider,true,i,0)
      }else path(under,[a0,a1,b1,b0],p.divider,true,i,0)
    }
  }
  const pointColor=(i:number,j:number)=>water?(a.values[i]<0?secondary:primary):focus>=0&&i!==focus&&series.length===1?p.divider:colored[j]
  const nBars=t==='column'?series.length:1,barWidth=w/count/(nBars+(n.gap??65)/100)
  if(columns){
    for(let j=0;j<nBars;j++)a.values.forEach((_,i)=>{
      const v=water?cumulative[i]:series[j].values[i],from=water&&i?cumulative[i-1]:0
      const cx=X(i)+(j-(nBars-1)/2)*barWidth,top=Y(v)
      rect(marks,cx-barWidth/2,Math.min(top,Y(from)),barWidth,Math.abs(top-Y(from)),pointColor(i,j),i,j)
      if(water&&i)rect(over,X(i-1)+barWidth/2,Y(from),w/count-barWidth,1.5,p.secondary,i,j)
      if(show&&(barWidth>38||i===focus)){
        text(fmt(water?a.values[i]:v),cx-barWidth*.65,top+(v>=from?-17:17),barWidth*1.3,p.text,20,'center',i===focus,i,j)
        if(t==='column'&&series.length===1&&barWidth>38)over.at(-1)!.role='nativeValue'
      }
    })
  }
  if(paired){
    // Keep tied or nearly tied ranks readable without moving their data points.
    const separated=(values:number[])=>{
      const order=values.map((v,i)=>({i,y:Y(v)})).sort((a,b)=>a.y-b.y)
      const gap=Math.min(27,h/Math.max(1,count-1))
      for(let i=1;i<count;i++)order[i].y=Math.max(order[i].y,order[i-1].y+gap)
      order[count-1].y=Math.min(bottom,order[count-1].y)
      for(let i=count-2;i>=0;i--)order[i].y=Math.min(order[i].y,order[i+1].y-gap)
      return order.sort((a,b)=>a.i-b.i).map(v=>v.y)
    }
    const leftY=separated(a.values),rightY=separated(b.values)
    if(slope){
      text(a.name,x-200,bottom+26,200,primary,18,'right',true)
      text(b.name,right,bottom+26,200,secondary,18,undefined,true)
    }
    labels.forEach((name,i)=>{
      const l=a.values[i],r=b.values[i],x1=dumb?H(l):x,x2=dumb?H(r):right,y1=dumb?row(i):Y(l),y2=dumb?row(i):Y(r)
      path(marks,[[x1,y1],[x2,y2]],i===focus?p.text:p.secondary,false,i,i)
      dot(x1,y1,9,primary,i,i);dot(x2,y2,9,secondary,i,i)
      if(dumb){
        text(name,n.x,y1,158,p.text,21,undefined,i===focus,i,i)
        if(show){
          if(h/count>=64){
            text(fmt(l),x1-44,y1-22,88,primary,17,'center',true,i,i)
            text(fmt(r),x2-44,y2+22,88,secondary,17,'center',true,i,i)
          }else{
            text(fmt(l),l<=r?x1-82:x1+16,y1,66,primary,16,l<=r?'right':undefined,true,i,i)
            text(fmt(r),r<l?x2-82:x2+16,y2,66,secondary,16,r<l?'right':undefined,true,i,i)
          }
          text('Δ '+fmt(gaps[i])+unit,right+12,y1,116,i===focus?primary:p.text,26,'right',true,i,i)
          if(summary)over.at(-1)!.role='chartFocus'
        }
      }else{
        if(leftY[i]!==y1)path(over,[[x-25,leftY[i]],[x-9,y1]],p.secondary,false,i,i)
        if(rightY[i]!==y2)path(over,[[right+9,y2],[right+25,rightY[i]]],p.secondary,false,i,i)
        text(name+(show?'   '+fmt(l):''),n.x,leftY[i],205,p.text,18,'right',i===focus,i,i)
        text((show?fmt(r)+'   ':'')+name,right+30,rightY[i],205,p.text,18,undefined,i===focus,i,i)
      }
    })
  }else if(xy){
    const size=t==='bubble'?Math.max(...c.values):1
    labels.forEach((name,i)=>{
      const cx=H(a.values[i]),cy=Y(b.values[i]),radius=t==='bubble'?Math.sqrt(c.values[i]/size)*Math.min(w,h)*.123:8
      dot(cx,cy,radius,i===focus?secondary:primary,i,0)
      if(show&&(count<=8||i===focus))text(name,cx-58,cy-radius-17,116,p.text,16,'center',i===focus,i,0)
    })
  }else if(!water&&t!=='column'){
    for(const [j,s] of series.entries()){
      if(t==='combo'&&!j||single&&j)continue
      s.values.forEach((v,i)=>{
        if(i&&t!=='error')path(marks,[[X(i-1),Y(s.values[i-1])],[X(i),Y(v)]],s.color,false,i,j)
        if(t==='error'){
          rect(marks,X(i)-1,Y(upper[i]),2,Y(lower[i])-Y(upper[i]),s.color,i,j)
          for(const val of [lower[i],upper[i]])rect(marks,X(i)-10,Y(val),20,2,s.color,i,j)
        }
        dot(X(i),Y(v),i===focus?9:5.5,s.color,i,j)
        if(show&&(i===focus||count<=8&&(single||series.length===1||t==='difference'))){
          const below=t==='difference'&&(v<series[1-j].values[i]||v===series[1-j].values[i]&&j===1)
          text(fmt(v),X(i)-56,Y(t==='error'?upper[i]:v)+(below?22:-21),112,s.color,18,'center',i===focus,i,j)
        }
      })
    }
    if(t==='difference'&&focus>=0){
      rect(over,X(focus)-1,Y(bandHigh[focus]),2,Y(bandLow[focus])-Y(bandHigh[focus]),p.text,focus,1)
      over.at(-1)!.role='chartFocus'
    }
  }
  return {formatCode:plan.code,plot,axis,horizontal,descending,between,under,marks,over,focus,pointColor,bandLow,bandHigh,nativeBand,summary}
}
