import {canvasId,canvasOf,type CanvasItem} from './canvas'
import type {Page} from './model'

export type LayerChange={id:string}&({action:'copy'|'delete'}|{action:'image';fit?:'cover'|'contain';focusX?:number;focusY?:number}|{action:'shape';opacity?:number;radius?:number;stroke?:string})
export function editCanvasLayer(page:Page,change:LayerChange){
  const {id,action,...style}=change,canvas=page.canvas
  const item=canvas?.items.find(node=>canvasId(node)===id)
  if(!canvas||canvas.diagram||!item||item.locked)throw Error('请先选择可编辑的画布图层')
  const diff:Partial<Page>={}
  let items=canvas.items,selected=id
  if(action==='copy'){
    // A new ID has no prior layout for reconciliation. Bake the visible edits into the copy.
    const copy:CanvasItem={...item,...page.adjustments?.[id],id:'copy-'+crypto.randomUUID()}
    delete copy.group
    selected=canvasId(copy)
    const shift=(v:number,max:number)=>v+16<=max?v+16:Math.max(0,v-16)
    copy.x=shift(copy.x,1280-copy.w);copy.y=shift(copy.y,720-copy.h)
    if(page.layerOrder)diff.layerOrder=[...page.layerOrder,selected]
    items=[...items,copy]
  }else if(action==='delete'){
    items=items.filter(node=>node!==item)
    selected=items.length?canvasId(items[items.length-1]):''
    diff.adjustments={...page.adjustments};delete diff.adjustments[id]
    diff.layerOrder=page.layerOrder?.filter(key=>key!==id)
    const animations=page.animations?.filter(a=>a.target!==id)
    diff.animations=animations?.length?animations.map((a,i)=>i?a:{...a,trigger:'click'}):undefined
  }else{
    if(item.kind!==(action==='image'?'image':'rect'))throw Error('画布图层类型已变化')
    items=items.map(node=>node===item?{...node,...style}:node)
  }
  diff.canvas=canvasOf({...canvas,items})
  return {diff,id:selected}
}
