import {automaticDiagram} from './diagram-edit'
import type {Diagram} from './diagram-native'
import type {CanvasItem} from './canvas'

const names={sequence:'时序图',feedback:'反馈循环',steps:'步骤图',flow:'流程图',architecture:'架构图'}
export type DiagramControls={diagram:Diagram;revise:(value:Diagram|null)=>boolean}

export function DiagramFields({diagram:d,revise,item,choose}:DiagramControls&{item:CanvasItem;choose:(id:string)=>void}){
  const node=d.nodes.find(n=>item.group==='node-'+n.id)
  const index=Number(item.id.match(/^(?:edge|message)-(\d+)$/)?.[1]),edge=d.edges[index]
  const freeEdges=d.kind!=='feedback'&&d.kind!=='steps'
  const name=(id:string)=>d.nodes.find(n=>n.id===id)?.label??id
  const selected=node?'node-'+node.id:edge?'edge-'+index:''
  const updateEdge=(value:typeof edge)=>revise({...d,edges:d.edges.map((e,i)=>i===index?value:e)})
  function field(title:string,current:string|undefined,update:(value:string|undefined)=>boolean,required=false){
    return <label key={selected+title+current}>{title}<input aria-label={'图解'+title} maxLength={300} defaultValue={current??''}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return
        if(e.key==='Escape'){e.currentTarget.value=current??'';e.currentTarget.blur()}
        if(e.key==='Enter')e.currentTarget.blur()
      }} onBlur={e=>{
        const input=e.currentTarget,value=input.value.trim()
        if(value===(current??'')||!update(required?value:value||undefined))input.value=current??''
      }}/></label>
  }
  return <fieldset aria-label="联动图解">
    <div className="draft-row">
      <strong>{names[d.kind]}</strong>
      <button title="清除节点手动位置，保留文字与格式" onClick={()=>revise(automaticDiagram(d))}>自动重排</button>
      <button title="转成普通画布，保留当前外观，移动节点不再更新连线" onClick={()=>revise(null)}>解除联动</button>
    </div>
    <div className="canvas-object"><label>对象<select aria-label="选择图解对象" value={selected} onChange={e=>choose('rect-canvas-'+e.target.value)}>
      <option disabled value="">选择节点或连线</option>
      <optgroup label="节点">{d.nodes.map((n,i)=><option key={n.id} value={'node-'+n.id}>{i+1} · {n.label}</option>)}</optgroup>
      <optgroup label="连线">{d.edges.map((e,i)=><option key={i} value={'edge-'+i}>{i+1} · {name(e.from)} → {name(e.to)}{e.label?' · '+e.label:''}</option>)}</optgroup>
    </select></label></div>
    {node&&<div className="draft-fields">
      {field('名称',node.label,label=>revise({...d,nodes:d.nodes.map(n=>n===node?{...n,label:label!}:n)}),true)}
      {field('说明',node.detail,detail=>revise({...d,nodes:d.nodes.map(n=>n===node?{...n,detail}:n)}))}
    </div>}
    {edge&&<div className="draft-fields">
      {freeEdges&&(['from','to'] as const).map(key=><label key={key}>{key==='from'?'起点':'终点'}<select aria-label={key==='from'?'图解起点':'图解终点'} value={edge[key]}
        onChange={e=>updateEdge({...edge,[key]:e.target.value})}>
        {d.nodes.map(n=><option key={n.id} value={n.id} disabled={n.id===edge[key==='from'?'to':'from']}>{n.label}</option>)}
      </select></label>)}
      {field('消息',edge.label,label=>updateEdge({...edge,label}),d.kind==='sequence')}
      {freeEdges&&<label>类型<select aria-label="图解消息类型" value={edge.reply?'reply':'request'} onChange={e=>updateEdge({...edge,reply:e.target.value==='reply'})}>
        <option value="request">请求</option><option value="reply">返回</option>
      </select></label>}
    </div>}
    <small>拖动节点后连线自动跟随。解除联动后可单独调整各图层。</small>
  </fieldset>
}
