import {checkConsistency,type ConsistencySpec} from './consistency-spec'
export const diagramKinds=['feedback','steps','sequence','flow','architecture'] as const
export type DiagramNode={id:string,label:string,detail?:string,x?:number,y?:number}
export type DiagramEdge={from:string,to:string,label?:string,reply?:boolean}
export type Diagram={
  kind:typeof diagramKinds[number];title:string;subtitle?:string;summary?:string
  nodes:DiagramNode[];edges:DiagramEdge[];theme?:'cinematic'|'light'
  consistency?:Partial<ConsistencySpec>
  palette?:Partial<Record<'background'|'text'|'secondary'|'accent'|'highlight',string>>;direction?:'RIGHT'|'DOWN'
}
export type DiagramInput=Omit<Diagram,'edges'>&{edges?:DiagramEdge[]}
function checkFields(value:unknown,names:string[]){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!names.includes(k)))throw Error('图解含未知字段或对象格式错误')
}
function text(v:unknown,required=false){
  if(v===undefined&&!required)return
  if(typeof v!=='string'||!v.trim()||v.length>300||/[\x00-\x1f]/.test(v))throw Error('图解文字限单行 1–300 字符')
}
export function diagramOf(value:unknown):Diagram{
  checkFields(value,['kind','title','subtitle','summary','theme','palette','direction','nodes','edges','consistency'])
  const d=value as DiagramInput
  if(d.consistency!==undefined)checkConsistency(d.consistency)
  if(!diagramKinds.includes(d.kind)||d.theme!==undefined&&!['cinematic','light'].includes(d.theme)||d.direction!==undefined&&!['RIGHT','DOWN'].includes(d.direction))throw Error('图解类型、方向或主题无效')
  text(d.title,true);text(d.subtitle);text(d.summary)
  if(d.palette!==undefined){
    checkFields(d.palette,['background','text','secondary','accent','highlight'])
    if(Object.values(d.palette).some(c=>typeof c!=='string'||!/^([a-f0-9]{6})$/i.test(c)))throw Error('图解色板应使用六位十六进制色值')
  }
  const max={sequence:5,feedback:5,steps:6,flow:32,architecture:32}[d.kind]
  if(!Array.isArray(d.nodes)||d.nodes.length<2||d.nodes.length>max)throw Error(`图解需要 2–${max} 个节点`)
  const ids=new Set<string>()
  for(const n of d.nodes){
    checkFields(n,['id','label','detail','x','y'])
    if(typeof n.id!=='string'||!/^[a-zA-Z0-9_][\w-]{0,47}$/.test(n.id)||ids.has(n.id)||Object.hasOwn(Object.prototype,n.id))throw Error('图解节点编号无效或重复')
    ids.add(n.id);text(n.label,true);text(n.detail)
    if(n.x!==undefined&&(!Number.isFinite(n.x)||n.x<0||n.x>=1280)||n.y!==undefined&&(!Number.isFinite(n.y)||n.y<0||n.y>=720))throw Error('节点位置超出画布')
  }
  const simple=d.kind==='steps'||d.kind==='feedback'
  const chain=d.nodes.slice(0,d.nodes.length-(d.kind==='feedback'?0:1)).map((n,i)=>({from:n.id,to:d.nodes[(i+1)%d.nodes.length].id}))
  const edges:DiagramEdge[]=d.edges===undefined&&simple?chain:d.edges!
  const limit=d.kind==='sequence'?8:64
  if(!Array.isArray(edges)||!edges.length||edges.length>limit)throw Error(`图解需要 1–${limit} 条连线`)
  if(simple&&edges.length!==chain.length)throw Error('步骤图请按顺序连接，反馈图最后一条边须回到起点')
  edges.forEach((e,i)=>{
    checkFields(e,['from','to','label','reply']);text(e.label,d.kind==='sequence')
    if(!ids.has(e.from)||!ids.has(e.to)||e.from===e.to||e.reply!==undefined&&typeof e.reply!=='boolean')throw Error(`第 ${i+1} 条连线的端点或回复标志无效`)
    if(simple&&(e.from!==chain[i].from||e.to!==chain[i].to))throw Error('步骤图请按顺序连接，反馈图最后一条边须回到起点')
  })
  return {...d,nodes:d.nodes.map(n=>({...n})),edges:edges.map(e=>({...e}))}
}
