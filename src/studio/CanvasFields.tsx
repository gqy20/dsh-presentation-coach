import {canvasId,type CanvasItem} from './canvas'
import type {ElementPatch} from './elements'
import type {Element} from './geometry'
import {DiagramFields,type DiagramControls} from './DiagramFields'
import {axes,diagramFrames,elementFields} from './element-contract'

export const layerLabels={front:'置于顶层',forward:'上移一层',backward:'下移一层',back:'置于底层'} as const

type Props={
  linked?:DiagramControls
  items:CanvasItem[];drawing:Element[];selected?:string;choose:(id:string)=>void
  apply:(changes:ElementPatch[])=>boolean;imageTools:(item:CanvasItem)=>React.ReactNode;disabled:boolean
}
function label(item:CanvasItem){
  const name=item.kind==='text'?item.text:item.kind==='image'?'图片 · '+item.id:'形状 · '+item.id
  return (item.locked?'已锁定 · ':'')+name.replace(/\s+/g,' ').slice(0,48)
}
export function CanvasFields({items,drawing,selected,choose,apply,imageTools,disabled,linked}:Props){
  // The inspector can reach covered and locked objects that cannot be picked directly.
  const nodes=new Map(items.map(item=>[canvasId(item),item]))
  const order=[...drawing].reverse().flatMap(item=>item.id&&nodes.has(item.id)?[item.id]:[])
  const ids=Array.from(new Set([...order,...nodes.keys()]))
  const counts=new Map<string,number>()
  for(const node of nodes.values())counts.set(label(node),(counts.get(label(node))??0)+1)
  const id=selected&&nodes.has(selected)?selected:ids[0]
  const item=nodes.get(id)
  if(!item)return null
  const box=drawing.find(el=>el.id===id)??item
  const member=linked&&item.group?.startsWith('node-')
  const free=!linked||diagramFrames.includes(item.id)
  function patch(change:ElementPatch){
    choose(id)
    return apply([{id,...change}])
  }
  return <fieldset className="canvas-fields" aria-label="画布编辑" disabled={disabled}>
    {linked&&<DiagramFields {...linked} item={item} choose={choose}/>}
    <div className="canvas-object">
      <label>图层<select aria-label="选择画布图层" value={id} onChange={event=>choose(event.target.value)}>
        {ids.map(key=>{
          const node=nodes.get(key)!,name=label(node)
          return <option key={key} value={key}>{counts.get(name)!>1?name+' · '+node.id:name}</option>
        })}
      </select></label>
      {!linked&&<button aria-pressed={!!item.locked} onClick={()=>patch({locked:!item.locked})}>{item.locked?'解锁':'锁定'}</button>}
    </div>
    <fieldset disabled={item.locked} key={id}>
      {item.kind==='text'&&(!linked||['title','subtitle','summary'].includes(item.id))&&<textarea rows={2} aria-label="画布文字" defaultValue={item.text} key={item.text}
        onBlur={event=>{
          const input=event.currentTarget
          if(input.value!==item.text&&!patch({replace:input.value}))input.value=item.text
        }} onKeyDown={event=>{
          if(event.nativeEvent.isComposing)return
          if(event.key==='Escape'){event.currentTarget.value=item.text;event.currentTarget.blur()}
          if((event.metaKey||event.ctrlKey)&&event.key==='Enter'){event.preventDefault();event.currentTarget.blur()}
        }}/>}
      {(free||member)&&<div className="draft-fields">
        {axes.map(axis=>{
          if(!free&&(axis==='w'||axis==='h'))return null
          const value=Number(box[axis].toFixed(2)),{min,max,label:name}=elementFields[axis]
          return <label key={axis+value}>{name}<input type="number" step="any" min={min} max={max} aria-label={'画布'+name} defaultValue={value}
            onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}}
            onBlur={event=>{
              const input=event.currentTarget,next=input.valueAsNumber
              if(next!==value&&(!Number.isFinite(next)||!patch({[axis]:next})))input.value=String(value)
            }}/></label>
        })}
      </div>}
      <div className="draft-row">
        {item.kind==='image'&&imageTools(item)}
        <select aria-label="调整画布层级" value="" onChange={event=>patch({layer:event.target.value as keyof typeof layerLabels})}>
          <option value="" disabled>调整层级</option>
          {Object.entries(layerLabels).map(([key,title])=><option key={key} value={key}>{title}</option>)}
        </select>
        {!linked&&item.group&&<button onClick={()=>patch({group:null})}>移出组合</button>}
      </div>
    </fieldset>
  </fieldset>
}
