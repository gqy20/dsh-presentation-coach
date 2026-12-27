import {Graph,layout,type GraphLabel,type NodeLabel,type EdgeLabel} from '@dagrejs/dagre'
import {units} from './chart-labels'
import type {Diagram} from './diagram-native'

type Box={x:number;y:number;w:number;h:number}
type Point=[number,number]
const center=(b:Box):Point=>[b.x+b.w/2,b.y+b.h/2]
function boundary(box:Box,[x,y]:Point):Point{
  const [cx,cy]=center(box),dx=x-cx,dy=y-cy
  const k=Math.max(Math.abs(dx)/(box.w/2),Math.abs(dy)/(box.h/2))
  return k?[cx+dx/k,cy+dy/k]:[cx+box.w/2,cy]
}

// Keep Dagre's rank and channel order. Project adjacent ranks onto orthogonal
// ports when there is room on both sides of the edge caption for an elbow.
function elbows(a:Box,b:Box,mid:Point,down:boolean,label?:Box,parallel=false):Point[]{
  const i=down?1:0,j=1-i,ac=center(a),bc=center(b),sign=Math.sign(bc[i]-ac[i])
  const half=(box:Box)=>(down?box.h:box.w)/2
  const p=ac[i]+half(a)*sign,q=bc[i]-half(b)*sign,r=label?half(label):0
  if((mid[i]-p)*sign<=r+10||(q-mid[i])*sign<=r+10)return []
  // Opposite requests and parallel arrows must not share the same arrowhead.
  if(parallel){
    const port=(c:Point,b:Box)=>Math.min(c[j]+(down?b.w:b.h)*.4,Math.max(c[j]-(down?b.w:b.h)*.4,mid[j]))
    ac[j]=port(ac,a);bc[j]=port(bc,b)
  }
  const pt=(x:number,y:number):Point=>down?[y,x]:[x,y]
  const x=(p+mid[i]-r*sign)/2,y=(q+mid[i]+r*sign)/2
  const points=[pt(p,ac[j])]
  if(ac[j]!==mid[j])points.push(pt(x,ac[j]),pt(x,mid[j]))
  if(bc[j]!==mid[j])points.push(pt(y,mid[j]),pt(y,bc[j]))
  points.push(pt(q,bc[j]))
  return points
}

export function layoutGraph(d:Diagram,area:Box){
  const down=d.direction==='DOWN'
  const graph=new Graph<GraphLabel,NodeLabel,EdgeLabel>({multigraph:true})
  graph.setGraph({rankdir:down?'TB':'LR',ranksep:down?62:94,nodesep:44,edgesep:48,marginx:2,marginy:2})
  // Internal keys do not depend on user-supplied IDs or the graph library's reserved names.
  const index=new Map(d.nodes.map((n,i)=>[n.id,i]))
  const key=(i:number)=>'n'+i
  const hasDetail=d.nodes.some(n=>n.detail)
  for(const [i,n] of d.nodes.entries()){
    const width=Math.max(220,Math.ceil(40+Math.max(units(n.label)*26,units(n.detail??'')*20)))
    graph.setNode(key(i),{width,height:hasDetail?100:82})
  }
  const ends=d.edges.map((edge,i)=>{
    const u=index.get(edge.from),v=index.get(edge.to)
    if(u===undefined||v===undefined)throw Error('未找到连线的节点')
    graph.setEdge(key(u),key(v),edge.label?{width:Math.ceil(units(edge.label)*20)+16,height:30,labelpos:'l',labeloffset:8}:{},String(i))
    return {u,v}
  })
  layout(graph)
  const {width,height}=graph.graph()
  if(!width||!height)throw Error('无法排布空图')
  const scale=Math.min(1,area.w/width,area.h/height)
  const left=area.x+(area.w-width*scale)/2,top=area.y+(area.h-height*scale)/2
  const box=(b:NodeLabel|EdgeLabel):Box=>({x:left+(b.x!-b.width!/2)*scale,y:top+(b.y!-b.height!/2)*scale,w:b.width!*scale,h:b.height!*scale})
  const original=d.nodes.map((_,i)=>box(graph.node(key(i))))
  const nodes=d.nodes.map(({id,x,y},i)=>({id,...original[i],x:x??original[i].x,y:y??original[i].y}))
  const edges=ends.map(({u,v},i)=>{
    const edge=graph.edge(key(u),key(v),String(i))
    const a=nodes[u],b=nodes[v]
    const dx=(t:number)=>(a.x-original[u].x)*(1-t)+(b.x-original[v].x)*t
    const dy=(t:number)=>(a.y-original[u].y)*(1-t)+(b.y-original[v].y)*t
    const label=d.edges[i].label?box(edge):undefined
    if(label){label.x+=dx(.5);label.y+=dy(.5)}
    const points:Point[]=edge.points!.map(({x,y},j,all)=>{
      const t=j/(all.length-1)
      return [left+x*scale+dx(t),top+y*scale+dy(t)]
    })
    if(points.length===3){
      const parallel=ends.some((e,j)=>j!==i&&(e.u===u&&e.v===v||e.u===v&&e.v===u))
      const route=elbows(a,b,points[1],down,label,parallel)
      if(route.length)return {points:route,label}
      // A manual move across ranks can put the old bend inside the node.
      if((dx(0)!==dx(1)||dy(0)!==dy(1))&&u!==v)return {points:[boundary(a,center(b)),boundary(b,center(a))],label}
    }
    points[0]=boundary(a,points[1]);points[points.length-1]=boundary(b,points[points.length-2])
    return {points,label}
  })
  return {nodes,edges,scale}
}
