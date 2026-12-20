import {linkHorizontal} from 'd3-shape'
import {type Element,units,wrap} from './geometry'
import type {Deck,Page} from './model'
import {px,scaleOf} from './type-scale'

type Node={id:string;label:string;note?:string;details?:string[];image?:number}
export type Diagram={tree?:boolean;resourcesTitle?:string;columns:Node[][];edges?:[string,string][];headings?:string[];lead?:string;summary?:string;curve?:boolean}
type Box={x:number;y:number;w:number;h:number}
type Point=[number,number]
export type PathPoint={x:number;y:number;controls?:[number,number,number,number]}
export function pathData(points:PathPoint[]){
  return points.map(({x,y,controls},i)=>(controls?'C'+controls.join(' ')+' ':i?'L':'M')+x+' '+y).join(' ')
}
export function validateDiagram(d:Diagram){
  const text=(v:unknown)=>typeof v==='string'&&v.trim()&&v.length<=180
  if(!Array.isArray(d?.columns)||!d.columns.length||d.columns.length>6)throw Error('流程图需要 1–6 列')
  if(d.headings!==undefined&&(!Array.isArray(d.headings)||d.headings.length!==d.columns.length||!d.headings.every(text)))throw Error('阶段标题需与列一一对应')
  if([d.resourcesTitle,d.lead,d.summary].some(v=>v!==undefined&&!text(v)))throw Error('流程说明无效')
  if(d.tree!==undefined&&typeof d.tree!=='boolean')throw Error('tree 需要布尔值')
  if(d.curve!==undefined&&typeof d.curve!=='boolean')throw Error('curve 需要布尔值')
  const ids=new Set<string>()
  for(const col of d.columns){
    if(!Array.isArray(col)||!col.length||col.length>5)throw Error('每列需要 1–5 个节点')
    for(const n of col){
      if(typeof n?.id!=='string'||!/^[a-zA-Z0-9_-]{1,40}$/.test(n.id)||ids.has(n.id)||!text(n.label))throw Error('节点需提供唯一 id 和 label')
      if(n.note!==undefined&&!text(n.note))throw Error('节点附注无效')
      if(n.details!==undefined&&(!Array.isArray(n.details)||!n.details.every(text)||n.details.length>8))throw Error('节点说明格式错误')
      if(n.image!==undefined&&(!Number.isInteger(n.image)||n.image<0))throw Error('配图编号无效')
      ids.add(n.id)
    }
  }
  if(d.edges!==undefined&&(!Array.isArray(d.edges)||d.edges.length>64||d.edges.some(e=>!Array.isArray(e)||e.length!==2||!ids.has(e[0])||!ids.has(e[1])||e[0]===e[1])))throw Error('连线需要两个不同的有效节点')
}
export function drawDiagram(deck:Deck,page:Page,items:Element[],errors:string[],top:number,bottom:number){
  let d:Diagram
  try{d=JSON.parse(page.body);validateDiagram(d)}catch(e){errors.push(e instanceof SyntaxError?'流程图需填写 JSON，包含 columns 和 edges':(e as Error).message);return}
  const scale=scaleOf(deck.design?.scale),color=deck.design?.defense?.color??'206250',ink='183738'
  const size=px(page.textSize??scale.body),small=px(scale.caption)
  const figures=page.course?.images.filter(i=>i.role==='figure')??[]
  const rect=(x:number,y:number,w:number,h:number,fill:string,radius=0)=>items.push({kind:'rect',x,y,w,h,color:fill,radius})
  function label(value:string,b:Box,font:number,fill:string,bold=false,role='body',left=false){
    const rows=value.split('\n').flatMap(v=>wrap(v,b.w-6,font))
    const pitch=font*1.32
    if(rows.length*pitch>b.h+.5)errors.push('流程文字空间不足 · 精简或拆分「'+value.slice(0,14)+'」')
    rows.forEach((value,i)=>items.push({...b,kind:'text',role,value,y:b.y+(b.h-rows.length*pitch)/2+i*pitch,h:pitch,
      color:fill,bold,size:font,align:left?undefined:'center'}))
  }
  const automatic=d.lead&&d.summary&&!page.source&&!d.headings&&!figures.length&&
    d.columns.length>=2&&d.columns.length<=3&&d.columns.every(c=>c.length===1&&c[0].details?.length&&!c[0].note&&c[0].image===undefined)
  if(d.tree??automatic){
    if(page.source||!d.lead||!d.summary||d.headings||figures.length||d.columns.length<2||d.columns.length>3||
      d.columns.some(col=>col.length!==1||!col[0].details?.length||col[0].note||col[0].image!==undefined)){
      errors.push('技术路线需要起点、结论及两至三个带有子项的分支')
      return
    }
    const branches=d.columns.map(col=>col[0])
    const span=1170/branches.length
    const center=(i:number)=>55+span*(i+.5)
    const y=top+98
    const link='609889'
    const dot=(x:number,y:number,r:number)=>items.push({kind:'rect',shape:'circle',x:x-r,y:y-r,w:2*r,h:2*r,color:link})
    const down=(x:number,y:number)=>items.push({kind:'rect',x:x-7,y:y-10,w:14,h:10,color:link,solid:true,path:[{x:0,y:0},{x:14,y:0},{x:7,y:10}]})
    const headWidth=Math.min(800,Math.max(350,d.lead.length*size*1.12+68))
    rect(640-headWidth/2,top,headWidth,56,color,10)
    label(d.lead,{x:640-headWidth/2,y:top,w:headWidth,h:56},size+2,'FFFFFF',true,'heading')
    rect(639,top+56,2,19,link)
    rect(center(0),top+74,span*(branches.length-1),2,link)
    const footH=wrap(d.summary,1100,size).length*size*1.32+22
    const end=bottom-footH
    const join=end-26
    const available=join-y-54
    const widths=branches.map(n=>Math.min(span-32,Math.max(270,units(n.label)*(size+2)+46,
      ...n.details!.map(v=>units(v)*size+80))))
    const nodes=branches.map((n,i)=>{
      const details=n.details!,width=widths[i],cx=center(i)
      const left=cx-width/2+10
      const w=width-42
      const heights=details.map(v=>v.split('\n').reduce((sum,line)=>sum+wrap(line,w-6,size).length,0)*size*1.32+7)
      const total=heights.reduce((a,b)=>a+b,0)+9*(details.length-1)
      if(total>available-16)errors.push('技术路线子项过多，请拆分「'+n.label+'」')
      let row=y+54+(available-total)/2
      rect(cx-1,top+74,2,y-top-83,link)
      down(cx,y)
      rect(cx-width/2,y,width,54,'DCEFE8',10)
      label(n.label,{x:cx-width/2,y,w:width,h:54},size+2,color,true,'heading')
      rect(left-1,y+54,2,available,link)
      details.forEach((value,k)=>{
        const h=heights[k],cy=row+h/2
        rect(left,cy-1,20,2,link)
        dot(left,cy,3)
        const box={x:left+20,y:row,w,h}
        items.push({...box,kind:'rect',radius:7,color:'FFFFFF',stroke:'A9CBBF'})
        label(value,box,size,ink)
        row+=h+9
      })
      dot(left,join,3)
      return {x:cx,w:width,left}
    })
    for(const [from,to] of d.edges??[]){
      const i=branches.findIndex(n=>n.id===from)
      if(branches[i+1]?.id!==to){errors.push('路线只支持相邻分支之间的前向箭头');continue}
      const start=nodes[i].x+nodes[i].w/2,finish=nodes[i+1].x-nodes[i+1].w/2
      rect(start,y+26,finish-start-10,2,link)
      items.push({kind:'rect',x:finish-11,y:y+20,w:11,h:14,solid:true,color:link,path:[{x:0,y:0},{x:11,y:7},{x:0,y:14}]})
    }
    rect(nodes[0].left,join-1,nodes[nodes.length-1].left-nodes[0].left,2,link)
    rect(639,join,2,17,link)
    down(640,end)
    const width=Math.min(1152,Math.max(490,d.summary.length*size*1.08+60))
    rect(640-width/2,end,width,footH,color,10)
    label(d.summary,{x:640-width/2+18,y:end,w:width-36,h:footH},size,'FFFFFF',true)
    return
  }
  const resources=d.columns.flat().every(n=>n.image===undefined)?figures:[]
  if(resources.length&&d.resourcesTitle){
    const cy=(top+78+bottom)/2
    rect(931,cy-1.5,16,3,color)
    rect(956,top+100,2,bottom-top-138,color)
    items.push({kind:'rect',x:946,y:cy-7,w:12,h:14,color,solid:true,path:[{x:0,y:0},{x:12,y:7},{x:0,y:14}]})
  }
  const count=d.columns.length,gap=d.edges?.length?64:26,w=((resources.length?866:1152)-gap*(count-1))/count
  const x=(i:number)=>64+i*(w+gap)
  const fork=d.lead&&count>1&&d.columns.every(col=>col.length===1&&col[0].details?.length)
  if(d.lead){
    label(d.lead,{x:64,y:top,w:1152,h:48},size+2,ink,true)
    if(fork){
      const bar=top+61
      rect(639,top+47,2,15,color)
      rect(x(0)+w/2,bar,x(count-1)-x(0),2,color)
      for(let i=0;i<count;i++)rect(x(i)+w/2-1,bar,2,30,color)
    }
    top+=83
  }
  if(resources.length){
    if(d.resourcesTitle)label(d.resourcesTitle,{x:962,y:top,w:254,h:48},size,color,true)
    rect(975,top+53,228,2,'B6D2C8')
    const step=(bottom-top-74)/resources.length
    if(!d.resourcesTitle)rect(953,top+6,1.5,bottom-top-12,'C9DED6')
    resources.forEach((f,i)=>{
      const pic=deck.assets?.[f.ref]
      if(!pic||step<70){errors.push('流程图右侧素材缺失或过多');return}
      const w=Math.min(240,(step-46)*pic.ratio),h=w/pic.ratio
      items.push({kind:'image',role:'figure',usage:'resource',data:pic.data,asset:f.ref,x:1089-w/2,y:top+74+i*step+(step-h-(f.caption?34:0))/2,w,h})
      if(f.caption)label(f.caption,{x:962,y:top+74+(i+1)*step-40,w:254,h:36},small,ink,false,'caption')
    })
  }
  if(d.headings){
    d.headings.forEach((s,i)=>{
      label(s,{x:x(i),y:top,w,h:48},size,color,true)
      rect(x(i),top+53,w,2,'B6D2C8')
    })
    top+=78
  }
  if(d.summary){
    const h=wrap(d.summary,1100,size).length*size*1.32+24
    bottom-=h
    rect(64,bottom,1152,h,'EDF5F2',8)
    label(d.summary,{x:86,y:bottom,w:1108,h},size,ink,true)
    bottom-=26
  }
  if(page.source){
    const h=wrap(page.source,1140,small).length*small*1.32
    bottom-=h
    label(page.source,{x:64,y:bottom,w:1152,h},small,'496460',false,'caption')
    bottom-=18
  }
  const boxes=new Map<string,Box>()
  const start=items.length
  for(const [i,col] of d.columns.entries()){
    const step=(bottom-top)/col.length
    for(const [j,n] of col.entries()){
      const details=n.details??[],picture=n.image!==undefined?deck.assets?.[figures[n.image]?.ref]:undefined
      const height=details.length||picture?step-14:Math.min(step-24,122)
      const b={x:x(i),y:top+j*step+(step-height)/2,w,h:height}
      boxes.set(n.id,b)
      if(height<40){errors.push('流程图空间不足，请减少节点');return}
      if(n.image!==undefined&&!picture){errors.push('流程图缺少配图 '+n.image);continue}
      const strong=count>1&&col.length===1&&i===count-1&&!details.length&&!picture
      if(picture){
        const labelH=n.label.split('\n').length*size*1.32+12
        label(n.label,{...b,h:labelH},size,color,true)
        const maxH=height-labelH-2*small*1.34-20
        if(maxH<48){errors.push('流程配图高度不足');continue}
        const width=Math.min(w-10,maxH*picture.ratio),h=width/picture.ratio
        items.push({kind:'image',role:'figure',asset:figures[n.image!].ref,data:picture.data,x:b.x+(w-width)/2,y:b.y+labelH+8+(maxH-h)/2,w:width,h})
        if(i)rect(b.x-gap/2,top+24,1.5,bottom-top-48,'CFDFD9')
        details.forEach((s,k)=>label(s,{...b,y:b.y+height-(details.length-k)*small*1.34,h:small*1.34},small,ink,false,'caption'))
      }else if(details.length){
        const head=70
        rect(b.x,b.y,w,head,color,8)
        label(n.label,{...b,h:head},size,'FFFFFF',true,'heading')
        const pitch=(height-head-16)/details.length
        details.forEach((s,k)=>{
          const y=b.y+head+12+pitch*k
          label(s,{...b,y,h:pitch},size,ink)
          if(k)rect(b.x+14,y,w-28,1,'D8E6E1')
        })
      }else{
        rect(b.x,b.y,w,height,strong?color:i===0?'DDEFE8':'EFF6F3',10)
        if(n.note&&step-height<132)errors.push('节点附注空间不足，请减少分支')
        if(n.note)label(n.note,{...b,y:b.y+height+12,h:54},small,ink,false,'caption')
        label(n.label,{...b,x:b.x+6,w:w-12},size,strong?'FFFFFF':ink,true)
      }
    }
  }
  const links:Element[]=[]
  for(const [from,to] of d.edges??[]){
    const a=boxes.get(from)!,b=boxes.get(to)!
    if(b.x<=a.x+a.w||b.x-a.x-a.w>gap+1){errors.push('连线只支持相邻列从左至右');continue}
    const center=(box:Box)=>box.y+(fork?35:box.h/2)
    const inset=d.curve?Math.sign(b.y-a.y)*15:0
    const source:Point=[a.x+a.w,center(a)+inset],target:Point=[b.x-10,center(b)-inset]
    const mid=(source[0]+target[0])/2
    const pts:PathPoint[]=[]
    const pen={moveTo:(x:number,y:number)=>pts.push({x,y}),bezierCurveTo:(x1:number,y1:number,x2:number,y2:number,x:number,y:number)=>pts.push({x,y,controls:[x1,y1,x2,y2]})}
    if(d.curve&&source[1]!==target[1])linkHorizontal().context(pen as unknown as CanvasRenderingContext2D)({source,target})
    else{
      pen.moveTo(...source)
      if(source[1]!==target[1])pts.push({x:mid,y:source[1]},{x:mid,y:target[1]})
      pen.moveTo(...target)
    }
    const make=(points:PathPoint[],fill=false)=>{
      const x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y))
      links.push({kind:'rect',color:'52877A',x,y,w:Math.max(1,...points.map(p=>p.x-x)),h:Math.max(1,...points.map(p=>p.y-y)),
        path:points.map(p=>({x:p.x-x,y:p.y-y,controls:p.controls?.map((v,i)=>v-(i%2?y:x)) as PathPoint['controls']})),solid:fill})
    }
    make(pts)
    const [tx,ty]=target
    make([{x:tx,y:ty-6},{x:tx+10,y:ty},{x:tx,y:ty+6}],true)
  }
  items.splice(start,0,...links)
}
