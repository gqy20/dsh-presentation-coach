import {useEffect,useRef,useState} from 'react'
import {canvasId,type CanvasItem} from './canvas'
import type {ElementPatch,Box} from './elements'
import type {Element} from './geometry'
import {DiagramFields,type DiagramControls} from './DiagramFields'
import {axes,diagramFrames,elementFields} from './element-contract'
import {Icon} from './Tools'
import type {LayerChange} from './CanvasLayer'
export {editCanvasLayer,type LayerChange} from './CanvasLayer'

export const layerLabels={front:'置于顶层',forward:'上移一层',backward:'下移一层',back:'置于底层'} as const
const paths={front:'M4 4h16M12 21V8m-6 6 6-6 6 6',back:'M4 20h16M12 3v13m-6-6 6 6 6-6',lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',unlock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0M12 14v3'}
export function LayerIcon({name}:{name:keyof typeof paths|'forward'|'backward'}){
  if(name==='forward'||name==='backward')return <Icon name={name==='forward'?'up':'lower'}/>
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>
}
const roles:Record<string,string>={title:'标题',subtitle:'副标题',summary:'结论',conclusion:'结论',body:'正文',caption:'图注',label:'标注',note:'说明',source:'来源',eyebrow:'引题',kicker:'引题',heading:'小标题',number:'编号',footer:'页脚',time:'时间标记'}
function label(item:CanvasItem){
  if(item.kind==='image')return '图片'
  if(item.kind==='rect')return item.route||item.arrow?'连接线':item.id==='rule'?'分隔线':'形状'
  const role=(item.role??item.id).split(/[-_]/)[0]
  return Object.hasOwn(roles,role)?roles[role]:'文字'
}

type Props={
  linked?:DiagramControls;changeLayer?:(change:LayerChange)=>void
  items:CanvasItem[];drawing:Element[];selected?:string;multiple:number;choose:(id:string)=>void;tools:React.ReactNode
  apply:(changes:ElementPatch[])=>boolean;imageTools:(item:CanvasItem)=>React.ReactNode;disabled:boolean
}
type Axis=typeof axes[number]
const round=(n:number)=>Number(n.toFixed(2))
function AxisInput({axis,value,commit}:{axis:Axis;value:number;commit:(value:number)=>boolean}){
  const ref=useRef<HTMLInputElement>(null),drag=useRef<number|undefined>(undefined)
  const {min,max,label:name}=elementFields[axis]
  const limit=(n:number)=>String(round(Math.min(max,Math.max(min,n))))
  useEffect(()=>{
    const input=ref.current!
    function wheel(event:WheelEvent){
      if(document.activeElement!==input||event.ctrlKey||event.metaKey||!event.deltaY)return
      event.preventDefault()
      input.value=limit((input.valueAsNumber||0)-Math.sign(event.deltaY)*(event.shiftKey?10:1))
    }
    input.addEventListener('wheel',wheel,{passive:false})
    return ()=>input.removeEventListener('wheel',wheel)
  },[min,max])
  function save(input:HTMLInputElement){
    const next=input.valueAsNumber
    if(next!==value&&(!Number.isFinite(next)||!commit(next)))input.value=String(value)
  }
  return <div className="canvas-axis">
    <span title={name+' · 左右拖动调整'} onPointerDown={e=>{
      if(e.button||ref.current!.matches(':disabled'))return
      e.currentTarget.setPointerCapture(e.pointerId);drag.current=e.clientX
    }} onPointerMove={e=>{if(drag.current!==undefined)ref.current!.value=limit(value+Math.round(e.clientX-drag.current))}}
      onPointerUp={()=>{if(drag.current!==undefined)save(ref.current!);drag.current=undefined}}
      onPointerCancel={()=>{drag.current=undefined;ref.current!.value=String(value)}}>{axis.toUpperCase()}</span>
    <input ref={ref} type="number" step="any" min={min} max={max} aria-label={'画布'+name} title={name+' · ↑ ↓ 或滚轮微调，按住 Shift 调整 10 px'} defaultValue={value}
      onBlur={event=>save(event.currentTarget)} onKeyDown={event=>{
        if(event.nativeEvent.isComposing)return
        const input=event.currentTarget
        if(event.key==='Escape')input.value=String(value)
        if(event.key==='Enter'||event.key==='Escape'){event.preventDefault();input.blur()}
        if(event.key==='ArrowUp'||event.key==='ArrowDown'){
          event.preventDefault();input.value=limit((input.valueAsNumber||0)+(event.key==='ArrowUp'?1:-1)*(event.shiftKey?10:1))
        }
      }}/>
  </div>
}
function Position({box,free,patch}:{box:Box;free:boolean;patch:(change:ElementPatch)=>boolean}){
  const [ratio,setRatio]=useState<number>()
  return <div className="canvas-axes" role="group" aria-label="位置与尺寸">
      {axes.map(axis=>{
        if(!free&&(axis==='w'||axis==='h'))return null
        const value=round(box[axis])
        return <AxisInput key={axis+value} axis={axis} value={value} commit={next=>patch({[axis]:next,...(ratio&&axis==='w'?{h:round(next/ratio)}:ratio&&axis==='h'?{w:round(next*ratio)}:{})})}/>
      })}
      {free&&<button type="button" aria-label="保持宽高比" aria-pressed={!!ratio} title="保持宽高比" onClick={()=>setRatio(ratio?undefined:box.w/box.h)}><Icon name="link"/></button>}
  </div>
}
function Properties({item,change}:{item:CanvasItem;change:(change:LayerChange)=>void}){
  const id=canvasId(item)
  function shapeInput(label:string,key:'opacity'|'radius',value:number,max:number){
    return <label>{label}<input type="number" min={0} max={max} step="any" key={value} defaultValue={value}
      onKeyDown={event=>{
        if(event.key==='Escape')event.currentTarget.value=String(value)
        if(event.key==='Enter'||event.key==='Escape')event.currentTarget.blur()
      }} onBlur={event=>{
        const input=event.currentTarget
        if(!input.value||!input.validity.valid)input.value=String(value)
        else if(input.valueAsNumber!==value)change({id,action:'shape',[key]:input.valueAsNumber/(key==='opacity'?100:1)})
      }}/>{key==='opacity'?'%':null}</label>
  }
  if(item.kind==='image')return <div className="canvas-crop">
    <label>适配<select aria-label="图片裁切" value={item.fit??'cover'} onChange={e=>change({id,action:'image',fit:e.target.value as 'cover'|'contain'})}><option value="cover">裁切填满</option><option value="contain">完整显示</option></select></label>
    {(['focusX','focusY'] as const).map(key=><label key={key}>{key==='focusX'?'水平':'垂直'}<input type="range" aria-label={key==='focusX'?'图片水平焦点':'图片垂直焦点'} min="0" max="100" key={item[key]} defaultValue={(item[key]??.5)*100}
      onChange={e=>{if(!e.currentTarget.matches(':active'))change({id,action:'image',[key]:e.currentTarget.valueAsNumber/100})}}
      onPointerUp={e=>{const n=e.currentTarget.valueAsNumber/100;if(n!==(item[key]??.5))change({id,action:'image',[key]:n})}}/></label>)}
  </div>
  if(item.kind==='rect')return <div className="canvas-appearance">
    {shapeInput('不透明度','opacity',round((item.opacity??1)*100),100)}
    {!item.route&&!item.arrow&&!item.shape&&<>{shapeInput('圆角','radius',item.radius??0,640)}
      <label>描边<input type="color" defaultValue={'#'+(item.stroke??item.color)} key={item.stroke} onChange={e=>{e.target.dataset.changed='true'}} onBlur={e=>{if(e.target.dataset.changed)change({id,action:'shape',stroke:e.target.value.slice(1)})}}/></label>
      {item.stroke&&<button type="button" onClick={()=>change({id,action:'shape',stroke:undefined})}>移除描边</button>}</>}
  </div>
  return null
}
export function CanvasFields({items,drawing,selected,multiple,choose,apply,imageTools,disabled,linked,changeLayer,tools}:Props){
  const nodes=new Map(items.map(item=>[canvasId(item),item]))
  const order=[...drawing].reverse().flatMap(item=>item.id&&nodes.has(item.id)?[item.id]:[])
  const ids=Array.from(new Set([...order,...nodes.keys()]))
  const names=new Map<string,string[]>()
  for(const [key,node] of nodes){const name=label(node);names.set(name,[...names.get(name)??[],key])}
  const id=multiple?'':selected??''
  const item=nodes.get(id)
  const picker=<label>图层<select aria-label="选择画布图层" value={id} onChange={event=>choose(event.target.value)}>
        <option value="" disabled>{multiple?`已选 ${multiple+1} 项`:'选择图层'}</option>
        {ids.map(key=>{
          const node=nodes.get(key)!,name=label(node),matches=names.get(name)!
          return <option key={key} value={key}>{node.locked?'已锁定 · ':''}{name}{matches.length>1?' '+(matches.indexOf(key)+1)+(node.kind==='text'?' · '+node.text.slice(0,8):''):''}</option>
        })}
      </select></label>
  const back=<button type="button" className="canvas-back" aria-label="返回页面设置" onClick={()=>choose('')}>页面</button>
  if(!item)return <fieldset className="canvas-fields" aria-label="画布编辑" disabled={disabled}>
    <div className="canvas-object">{picker}{!!multiple&&back}</div>
    {tools}
  </fieldset>
  const box=drawing.find(el=>el.id===id)??item
  const member=linked&&item.group?.startsWith('node-')
  const free=!linked||diagramFrames.includes(item.id)
  function patch(change:ElementPatch){choose(id);return apply([{id,...change}])}
  const lock=item.locked?'解锁':'锁定'
  return <fieldset className="canvas-fields" aria-label="画布编辑" disabled={disabled}>
    <div className="canvas-object">
      {picker}
      {item.kind==='image'&&!item.locked&&<div className="canvas-replace">{imageTools(item)}</div>}
      {!linked&&<button type="button" title={lock} aria-label={lock} aria-pressed={!!item.locked} onClick={()=>patch({locked:!item.locked})}><LayerIcon name={item.locked?'lock':'unlock'}/></button>}
      {back}
    </div>
    {linked&&<DiagramFields {...linked} item={item} choose={choose}/>}
    <fieldset disabled={item.locked} key={id}>
      {item.kind==='text'&&free&&<textarea rows={2} aria-label="画布文字" defaultValue={item.text} key={item.text}
        onBlur={event=>{
          const input=event.currentTarget
          if(input.value!==item.text&&!patch({replace:input.value}))input.value=item.text
        }} onKeyDown={event=>{
          if(event.nativeEvent.isComposing)return
          if(event.key==='Escape'){event.currentTarget.value=item.text;event.currentTarget.blur()}
          if((event.metaKey||event.ctrlKey)&&event.key==='Enter'){event.preventDefault();event.currentTarget.blur()}
        }}/>}
      {item.kind==='text'&&!item.locked&&tools}
      {changeLayer&&!linked&&<Properties item={item} change={changeLayer}/>}
      {(free||member)&&<Position box={box} free={free} patch={patch}/>}
      <div className="canvas-order" role="group" aria-label="调整画布层级">
        <span>层级</span>
        {Object.entries(layerLabels).map(([key,title])=>{
          const layer=key as keyof typeof layerLabels
          return <button type="button" aria-label={title} title={title} key={key} onClick={()=>patch({layer})}><LayerIcon name={layer}/></button>
        })}
        <button type="button" title="还原位置、尺寸和样式" aria-label="还原图层调整" onClick={()=>patch({reset:true})}><Icon name="reset"/></button>
        {!linked&&item.group&&<button type="button" onClick={()=>patch({group:null})}>移出组合</button>}
      </div>
    </fieldset>
    {(item.kind!=='text'||item.locked)&&tools}
  </fieldset>
}
