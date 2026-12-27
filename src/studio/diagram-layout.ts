import type {CanvasItem} from './canvas'
import type {Diagram} from './diagram-native'
import {units} from './chart-labels'
import {layoutGraph} from './diagram-graph'
import {routeRect} from './route'
import {consistencySpec,dark} from './consistency-spec'

type Box={x:number;y:number;w:number;h:number}
type Point=[number,number]
const cx=(box:Box)=>box.x+box.w/2
const cy=(box:Box)=>box.y+box.h/2
function tint(base:string,ink:string,amount:number){
  return [0,2,4].map(i=>Math.round(parseInt(base.slice(i,i+2),16)*(1-amount)+parseInt(ink.slice(i,i+2),16)*amount).toString(16).padStart(2,'0')).join('').toUpperCase()
}

// The order of nodes is significant in a sequence, steps or feedback loop.
// Coordinates, including user positions, always specify the top-left of a box.
function row(d:Diagram,width:number,top:number,legacy:boolean){
  const seq=d.kind==='sequence',loop=d.kind==='feedback',count=d.nodes.length
  const gap=seq?40:loop?80:88,h=seq?104:loop?157:175
  const available=(width-gap*(count-1))/count
  const w=Math.min(seq?400:loop?290:356,legacy?available:Math.floor(available))
  const left=(1280-count*w-gap*(count-1))/2
  return d.nodes.map((node,i)=>({id:node.id,x:node.x??left+i*(w+gap),y:node.y??Math.max(top,seq?177:loop?239:280),w,h}))
}

export function diagramItems(d:Diagram,legacy=false):CanvasItem[]{
  const items:CanvasItem[]=[]
  const s=consistencySpec({consistency:d.consistency})
  const margin=legacy?66:s.margin,width=1280-2*margin
  const top=legacy?172:Math.max(172,s.subtitleY+53),limit=s.ruleY-s.gap
  const light=d.theme==='light'
  const {background=light?'FAFAF7':'0C2022',text:ink=light?'142F32':'FCFBF1',secondary=light?'405A60':'B9CFCA',accent=light?'A03E19':'FF946B',highlight=light?'006651':'93E8CE'}=d.palette??{}
  const border=tint(background,secondary,.36),surface=tint(background,secondary,.075)
  function text(id:string,value:string|undefined,x:number,y:number,w:number,size:number,color=ink,bold=false,group?:string,left=false){
    if(!value)return
    const fit=Math.min(Math.round(size),Math.floor((w-3)/units(value)))
    if(fit<14)throw Error(`图解 ${id} 文字空间不足，请精简文字或减少节点`)
    const item:CanvasItem={id,kind:'text',text:value,x,y:y-fit*.62,w,h:fit*1.24,size:fit,font:id==='title'?'Songti SC':'PingFang SC',bold,color,role:id.split('-')[0],align:left?'left':'center',...(group&&{group})}
    if(!legacy){
      if(id==='title'){item.y=s.titleY;item.font=s.titleFont}
      if(id==='subtitle')item.y=s.subtitleY
      if(id==='summary'){item.y=s.summaryY;item.h=s.summaryHeight;item.font=s.summaryFont;item.align=s.summaryAlign}
    }
    items.push(item)
  }
  function route(id:string,points:Point[],color:string,options:NonNullable<Parameters<typeof routeRect>[3]>,group?:string){
    items.push({...routeRect(id,points,color,options),role:id.split('-')[0],...(group&&{group})})
  }
  text('title',d.title,legacy?64:margin,72,legacy?1152:width,legacy?52:s.titleSize,ink,true,undefined,true)
  text('subtitle',d.subtitle,margin,133,width,23,secondary,false,undefined,true)
  if(d.summary){
    const color=dark(background)?s.ruleColor:s.lightRuleColor
    items.push({id:'rule',kind:'rect',x:margin,y:legacy?626:s.ruleY,w:width,h:legacy?2:s.ruleHeight,color:legacy?border:color})
    text('summary',d.summary,margin,669,width,legacy?28:s.summarySize,ink,false,undefined,true)
  }
  const sequence=d.kind==='sequence',feedback=d.kind==='feedback',steps=d.kind==='steps'
  const graph=sequence||feedback||steps?undefined:layoutGraph(d,{x:margin,y:top,w:width,h:(!legacy&&d.summary?limit:607)-top})
  const boxes=graph?.nodes??row(d,width,top,legacy)
  const byId=new Map(boxes.map(b=>[b.id,b]))
  if(sequence){
    const top=Math.max(...boxes.map(b=>b.y+b.h)),bottom=d.summary?(legacy?598:limit):672
    const pitch=Math.min(100,(bottom-top-17)/d.edges.length)
    if(pitch<36)throw Error('时序图消息空间不足，请上移参与者或拆分消息')
    for(const b of boxes)route('life-'+b.id,[[cx(b),b.y+b.h],[cx(b),bottom]],tint(background,secondary,.58),{width:2,dash:true},'node-'+b.id)
    d.edges.forEach((e,i)=>{
      const start=cx(byId.get(e.from)!),end=cx(byId.get(e.to)!),mid=(start+end)/2
      const y=top+pitch*i+Math.max(pitch*.75,35),color=e.reply?highlight:accent
      route('edge-'+i,[[start,y],[end,y]],color,{width:3,head:'end',dash:!!e.reply})
      if(!e.label)return
      const size=Math.min(24,Math.floor(pitch*.49)),w=Math.min(Math.abs(start-end)-24,Math.ceil(units(e.label)*size)+22)
      const my=y-size*.9-3
      // Mask intermediate lifelines behind long-distance message captions.
      if(boxes.some(b=>Math.abs(cx(b)-mid)<w/2))items.push({id:'mask-'+i,kind:'rect',x:mid-w/2,y:my-size*.68,w,h:size*1.36,color:background})
      text('message-'+i,e.label,mid-w/2,my,w,size,color)
    })
  }else if(graph){
    graph.edges.forEach(({points,label},i)=>{
      const e=d.edges[i],color=e.reply?highlight:accent
      route('edge-'+i,points,color,{width:2.5,head:'end',curve:'round',dash:!!e.reply})
      if(label)text('message-'+i,e.label,label.x,cy(label),label.w,20*graph.scale,color)
    })
  }else{
    d.edges.forEach((e,i)=>{
      const a=byId.get(e.from)!,b=byId.get(e.to)!
      if(feedback&&i===d.edges.length-1){
        const bottom=Math.max(...boxes.map(box=>box.y+box.h))
        const y=Math.min(bottom+126,d.summary?(legacy?602:limit):675)
        if(y-bottom<52)throw Error('回流路径空间不足，请上移节点')
        route('edge-'+i,[[cx(a),a.y+a.h],[cx(a),y],[cx(b),y],[cx(b),b.y+b.h]],highlight,{width:3,curve:'round',head:'end'})
        text('message-'+i,e.label,Math.min(cx(a),cx(b))+20,y-28,Math.abs(cx(a)-cx(b))-40,24,highlight)
        return
      }
      const color=e.reply?highlight:accent,dx=cx(b)-cx(a),dy=cy(b)-cy(a)
      // A vertical stack uses top/bottom ports; otherwise route via the gutter.
      const vertical=Math.abs(dx)<(a.w+b.w)/2&&Math.abs(dy)>=(a.h+b.h)/2
      const x=(cx(a)+cx(b))/2,y=(cy(a)+cy(b))/2
      const start:Point=vertical?[cx(a),cy(a)+Math.sign(dy)*a.h/2]:[cx(a)+Math.sign(dx)*a.w/2,cy(a)]
      const end:Point=vertical?[cx(b),cy(b)-Math.sign(dy)*b.h/2]:[cx(b)-Math.sign(dx)*b.w/2,cy(b)]
      const bends:Point[]=vertical&&dx?[[cx(a),y],[cx(b),y]]:!vertical&&dy?[[x,cy(a)],[x,cy(b)]]:[]
      route('edge-'+i,[start,...bends,end],color,{width:3,head:'end',curve:'round',dash:!!e.reply})
      if(e.label){
        const w=Math.min(200,Math.ceil(units(e.label)*20)+8)
        if(vertical)text('message-'+i,e.label,x+15,y-18,w,20,color)
        else if(w>Math.abs(end[0]-start[0])-4||dy)text('message-'+i,e.label,x-w/2,Math.min(a.y,b.y)-24,w,20,color)
        else text('message-'+i,e.label,x-w/2,y-23,w,20,color)
      }
    })
  }
  const scale=graph?.scale??1
  boxes.forEach((box,i)=>{
    const n=d.nodes[i],group='node-'+n.id,focus=(steps||feedback)&&i===boxes.length-1
    const {x,y,w,h}=box
    items.push({id:group,group,role:'node',kind:'rect',x,y,w,h,color:focus?tint(background,highlight,.12):surface,stroke:focus?highlight:border,radius:10})
    const spaced=steps||feedback
    const labelSize=scale*(spaced?34:sequence?29:26),detailSize=scale*(spaced?23:sequence?21:20)
    const offset=spaced?27:21*scale
    text('label-'+n.id,n.label,x+9,cy(box)-(n.detail?offset:0),w-18,labelSize,focus?highlight:ink,true,group)
    text('detail-'+n.id,n.detail,x+8,cy(box)+offset,w-16,detailSize,secondary,false,group)
  })
  return items
}
