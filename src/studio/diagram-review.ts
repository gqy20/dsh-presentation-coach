import type {Element,RectElement} from './geometry'
import type {PathPoint} from './diagram'
import type {Finding} from './quality'
import {ink} from './visual-review'
import {routePath} from './route'

type Box=Pick<Element,'x'|'y'|'w'|'h'>
type Point=Pick<PathPoint,'x'|'y'>
const center=(b:Box)=>b.x+b.w/2
const overlaps=(a:Box,b:Box)=>Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>2&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>2
const contains=(a:Box,b:Box,margin=0)=>a.x<=b.x+margin&&a.y<=b.y+margin&&a.x+a.w+margin>=b.x+b.w&&a.y+a.h+margin>=b.y+b.h
function anchored(p:Point,b:Box){
  const dx=Math.abs(p.x-center(b))-b.w/2,dy=Math.abs(p.y-b.y-b.h/2)-b.h/2
  return Math.abs(Math.max(dx,dy))<=3
}

// Subdivide only curves. The curvature bound keeps the chord error below
// half a slide pixel for both short round corners and long cubic connectors.
function flatten(path:PathPoint[]){
  const points:Point[]=[]
  path.forEach(({x,y,controls},i)=>{
    if(i&&controls){
      const [x1,y1,x2,y2]=controls,a=path[i-1]
      const bend=Math.max(Math.hypot(a.x-2*x1+x2,a.y-2*y1+y2),Math.hypot(x1-2*x2+x,y1-2*y2+y))
      const count=Math.ceil(Math.sqrt(1.5*bend))
      for(let j=1;j<count;j++){
        const t=j/count,u=1-t
        points.push({x:u**3*a.x+3*u*u*t*x1+3*u*t*t*x2+t**3*x,y:u**3*a.y+3*u*u*t*y1+3*u*t*t*y2+t**3*y})
      }
    }
    points.push({x,y})
  })
  return points
}

// Clip to the interior so that an endpoint exactly on a port is valid.
function through(points:Point[],box:Box,inset:number){
  const left=box.x+inset,right=box.x+box.w-inset,top=box.y+inset,bottom=box.y+box.h-inset
  if(left>=right||top>=bottom)return false
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i]
    if(Math.max(a.x,b.x)<=left||Math.min(a.x,b.x)>=right||Math.max(a.y,b.y)<=top||Math.min(a.y,b.y)>=bottom)continue
    const dx=b.x-a.x,dy=b.y-a.y
    if(!dx||!dy)return true
    const x1=(left-a.x)/dx,x2=(right-a.x)/dx,y1=(top-a.y)/dy,y2=(bottom-a.y)/dy
    if(Math.max(0,Math.min(x1,x2),Math.min(y1,y2))<Math.min(1,Math.max(x1,x2),Math.max(y1,y2)))return true
  }
  return false
}

// Only strict, interior crossings count. A shared port and an intentional
// intersection with a lifeline are both common in a sequence diagram.
function crossing(a:Point[],b:Point[]){
  function side(p:Point,q:Point,r:Point){return (q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x)}
  for(let i=1;i<a.length;i++)for(let j=1;j<b.length;j++){
    const p=a[i-1],q=a[i],r=b[j-1],s=b[j]
    if(side(p,q,r)*side(p,q,s)<0&&side(r,s,p)*side(r,s,q)<0)return true
  }
  return false
}

export function inspectDiagram(page:number,items:Element[]){
  const findings:Finding[]=[]
  const nodes=new Map<string,RectElement>(),lines=new Map<string,RectElement>()
  const labels=new Map<string,Box>(),edges:RectElement[]=[],masks=new Map<string,RectElement>()
  for(const n of items){
    if(n.kind!=='rect'||(n.opacity??1)<=.1)continue
    const key=n.id?.replace(/^rect-canvas-/,'')??''
    if(key.startsWith('node-'))nodes.set(key.slice(5),n)
    if(key.startsWith('mask-')&&(n.opacity??1)===1)masks.set('message-'+key.slice(5),n)
    if(/^(?:life|lifeline)-/.test(key))lines.set(key.slice(key.indexOf('-')+1),n)
    if(n.route)edges.push(n)
  }
  if(!nodes.size&&!lines.size&&!edges.length&&!items.some(n=>n.id?.startsWith('text-canvas-message-')))return findings
  const warn=(element:string|undefined,code:string,fix:string,actual?:number,limit?:number)=>{
    findings.push({page,element,code,level:'warning',fix,actual,limit})
  }
  for(const n of items){
    if(n.kind!=='text'||!n.value.trim()||!n.id)continue
    const key=n.id.replace(/^text-canvas-/,'')
    const box=ink(n)
    const frame=nodes.get(key.slice(key.indexOf('-')+1))
    if(frame&&/^(?:label|detail)-/.test(key)&&!contains(frame,box,2)){
      warn(n.id,'DIAGRAM_LABEL_OUTSIDE',`文字超出节点 ${frame.id}，请调整文本位置、扩大节点或精简文字`)
    }
    if(/^(?:message|detail|lane|label)-/.test(key)){
      for(const [id,prev] of labels)if(overlaps(prev,box)){
        warn(n.id,'DIAGRAM_LABEL_OVERLAP',`图解文字与 ${id} 重叠，请拉开间距或缩短标注`)
        break
      }
    }
    labels.set(key,box)
  }
  const boxes=[...nodes.values()]
  boxes.forEach((node,i)=>{
    const other=boxes.find((b,j)=>j<i&&overlaps(node,b))
    if(other)warn(node.id,'DIAGRAM_NODE_OVERLAP',`节点与 ${other.id} 重叠，请调整节点间距或重新布局`)
  })
  for(const [key,line] of lines){
    const title=labels.get('label-'+key)??labels.get('lane-'+key),node=nodes.get(key)??title
    if(!node)continue
    const xs=line.route?routePath(line).map(p=>p.x):[center(line)]
    const drift=Math.max(...xs.map(x=>Math.abs(x-center(node))),title?Math.abs(center(title)-center(node)):0)
    if(drift>3)warn(line.id,'DIAGRAM_LIFELINE_OFFSET',`请将生命线与参与者 ${key} 的标题和节点垂直中轴对齐`,Math.round(drift),3)
  }
  const prior:{id:string;path:Point[]}[]=[]
  const targets=lines.size?[...lines.values()]:boxes
  for(const edge of edges){
    const path=flatten(routePath(edge))
    const node=boxes.find(b=>through(path,b,2))
    if(node)warn(edge.id,'DIAGRAM_EDGE_THROUGH_NODE',`连线穿过节点 ${node.id}，请改用绕行路径或调整连接端口`)
    else if(edge.role==='edge'&&targets.length&&[path[0],path.at(-1)!].some(p=>!targets.some(b=>anchored(p,b)))){
      warn(edge.id,'DIAGRAM_EDGE_DETACHED','连线端点已脱离节点或生命线，请重新布局或对准端口')
    }
    const life=edge.role==='life'||edge.id?.startsWith('rect-canvas-life-')
    for(const [key,box] of labels){
      const mask=life&&masks.get(key)
      if(mask&&contains(mask,box)&&items.indexOf(mask)>items.indexOf(edge))continue
      if(!through(path,box,1-edge.route!.width/2))continue
      warn(edge.id,'DIAGRAM_EDGE_OVER_TEXT',`连线穿过文字 ${key}，请移动标注或调整路径`)
      break
    }
    // Bound pairwise work for arbitrary freehand paths on the same canvas.
    if(edge.id&&/^((rect-)?canvas-)?edge-/.test(edge.id)&&path.length<=32&&prior.length<64){
      const hit=prior.find(other=>crossing(path,other.path))
      if(hit)findings.push({page,element:edge.id,level:'suggestion',code:'DIAGRAM_EDGE_CROSSING',fix:`连线与 ${hit.id} 交叉，可调整节点顺序减少交叉`})
      prior.push({id:edge.id,path})
    }
  }
  return findings
}
