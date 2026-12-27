import type {CanvasItem} from './canvas'
import {diagramOf,type DiagramEdge} from './diagram-native'

// Opt-in interchange with editors that can only save grouped canvas primitives.
// A plain canvas (including every old recipe) must never be inferred as a graph.
export function portableDiagram(items:CanvasItem[]){
  const byId=new Map(items.map(i=>[i.id,i]))
  const marker=byId.get('title')?.role?.match(/^diagram-v1-(sequence|feedback|steps)$/)
  if(!marker||items.some(i=>i.kind==='image'||i.locked))return
  const get=(id:string)=>{const t=byId.get(id);return t?.kind==='text'?t.text:undefined}
  const nodes=items.flatMap(i=>{
    const m=i.id.match(/^label-(n\d+)$/)
    if(!m||i.kind!=='text')return []
    const id=m[1],detail=get('detail-'+id)
    return [{id,label:i.text,...(detail&&{detail})}]
  })
  if(nodes.some((n,i)=>n.id!=='n'+i||byId.get('node-'+n.id)?.kind!=='rect'))return
  const edges:DiagramEdge[]=[]
  for(const item of items){
    if(!/^edge-\d+$/.test(item.id))continue
    const m=item.role?.match(/^(request|reply)-(n\d+)-(n\d+)$/)
    if(!m||item.id!=='edge-'+edges.length)return
    const label=get('message-'+edges.length)
    edges.push({from:m[2],to:m[3],...(label&&{label}),...(m[1]==='reply'&&{reply:true})})
  }
  const subtitle=get('subtitle'),summary=get('summary')
  try{return diagramOf({kind:marker[1],title:get('title'),nodes,edges,...(subtitle&&{subtitle}),...(summary&&{summary})})}
  catch{return undefined}
}
