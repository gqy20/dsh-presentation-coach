import {canvasId,canvasOf,type Canvas,type CanvasItem} from './canvas'
import type {Diagram} from './diagram-native'
import type {Page} from './model'
import type {Adjustment,Box} from './elements'
import {diagramFrames} from './element-contract'

export function automaticDiagram(d:Diagram):Diagram{
  return {...d,nodes:d.nodes.map(({x,y,...node})=>node)}
}

// Rebuild once per gesture. Keep independent formatting and animation IDs,
// dropping only stale layer references when optional captions disappear.
export function reviseDiagram(page:Page,diagram:Diagram|null):Page{
  const original=page.canvas
  if(!original?.diagram)throw Error('本页没有联动图解')
  const {diagram:previous,...plain}=original
  if(!diagram)return {...page,canvas:{...plain,items:plain.items.map(item=>item.role?.startsWith('diagram-v1-')?{...item,role:'title'}:item)}}
  const canvas=canvasOf({...original,diagram})
  const before=new Set(original.items.map(canvasId)),after=new Set(canvas.items.map(canvasId))
  const retained=(id:string)=>!before.has(id)||after.has(id)
  return {...page,canvas,...(page.title===previous.title&&{title:diagram.title}),
    ...(page.layerOrder&&{layerOrder:page.layerOrder.filter(retained)}),
    ...(page.adjustments&&{adjustments:Object.fromEntries(Object.entries(page.adjustments).filter(([id])=>retained(id)))})}
}

export function editLinked(canvas:Canvas){
  const source=canvas.diagram!
  const diagram:Diagram={...source,nodes:source.nodes.map(n=>({...n})),edges:source.edges.map(e=>({...e}))}
  const moves=new Map<string,number>()
  let changed=false
  function move(node:CanvasItem,item:Box,style:Adjustment){
    // These layers do not anchor nodes or routes. Keep their geometry as a
    // reversible adjustment across semantic edits and diagram regeneration.
    if(diagramFrames.includes(node.id))return
    if(style.w!==undefined||style.h!==undefined)throw Error('图解自动计算尺寸，单独缩放请先解除联动')
    if(style.x===undefined&&style.y===undefined)return
    const target=diagram.nodes.find(n=>node.group==='node-'+n.id)
    const frame=target&&canvas.items.find(i=>i.id==='node-'+target.id)
    if(!target||!frame)throw Error('请拖动节点或节点文字，单独移动其他图层请先解除联动')
    for(const axis of ['x','y'] as const){
      const position=style[axis]
      if(position===undefined)continue
      const delta=position-item[axis],key=axis+target.id
      const prior=moves.get(key)
      if(prior!==undefined&&Math.abs(prior-delta)>.01)throw Error('同一节点的各图层不能分别移动')
      moves.set(key,delta)
      if(Math.abs(delta)>.001){target[axis]=frame[axis]+delta;changed=true}
      delete style[axis]
    }
  }
  function replace(id:string,text:string){
    if(id==='title'||id==='subtitle'||id==='summary')diagram[id]=text
    else if(/^message-\d+$/.test(id)&&diagram.edges[Number(id.slice(8))])diagram.edges[Number(id.slice(8))].label=text
    else {
      const node=diagram.nodes.find(n=>'label-'+n.id===id||'detail-'+n.id===id)
      if(!node)throw Error('该文字由图解生成，单独修改请先解除联动')
      node[id.startsWith('label-')?'label':'detail']=text
    }
    changed=true
  }
  return {move,replace,finish:(page:Page)=>changed?reviseDiagram(page,diagram):page}
}
