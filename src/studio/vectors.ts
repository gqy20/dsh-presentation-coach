import {DOMParser,XMLSerializer,type Element as XmlElement} from '@xmldom/xmldom'
import type {Picture} from './model'

export const vectorPrefix='data:image/svg+xml;base64,'
export function sourceOf(data:string){
  return new TextDecoder('utf8',{fatal:true}).decode(Uint8Array.from(atob(data.slice(vectorPrefix.length)),char=>char.charCodeAt(0)))
}
const tags=new Set('svg g defs path rect circle ellipse line polyline polygon text tspan title desc linearGradient radialGradient stop marker clipPath mask'.split(' '))
const paint=/^(?:none|currentColor|transparent|#[a-fA-F0-9]{3,8}|[a-zA-Z]+)$/
export type NodeEdit={node:number;text?:string;fill?:string;stroke?:string;size?:number;dx?:number;dy?:number}
export function vector(source:string,edit?:NodeEdit){
  if(typeof source!=='string'||source.length>1500000||/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)|<\s*(?:script|foreignObject)|\\|@import/i.test(source))throw Error('SVG 含脚本、外部资源或过大')
  const doc=new DOMParser({onError:()=>{throw Error('SVG XML 格式无效')}}).parseFromString(source,'image/svg+xml')
  const root=doc.documentElement
  if(!root||root.tagName!=='svg')throw Error('需要 SVG 根元素')
  const nodes:XmlElement[]=[]
  function visit(node:XmlElement,depth:number){
    if(depth>48||nodes.length>=5000||!tags.has(node.tagName)||node.namespaceURI&&node.namespaceURI!=='http://www.w3.org/2000/svg')throw Error('不支持的 SVG 元素：'+node.tagName)
    nodes.push(node)
    for(const attr of Array.from(node.attributes)){
      if(/^on|href|^src$|^xml:base|^xmlns:(?!xlink$)/i.test(attr.name)||/\\|@|\/\*|(?:https?|file|data|javascript):|url\s*\(/i.test(attr.value.replace(/url\(#[\w-]+\)/g,''))&&!/^xmlns(:xlink)?$/.test(attr.name))throw Error('SVG 不能包含脚本或外部资源')
    }
    for(const child of Array.from(node.childNodes))if(child.nodeType===1)visit(child as XmlElement,depth+1)
  }
  visit(root,0)
  const box=root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  const dimension=(name:string)=>Number(root!.getAttribute(name)?.replace(/px$/,''))
  const width=box?.[2]??dimension('width'),height=box?.[3]??dimension('height')
  if(box&&(box.length!==4||!box.every(Number.isFinite))||![width,height].every(value=>value>0&&value<=16384)||width/height>100||height/width>100)throw Error('请设置有效的 SVG viewBox 或宽高')
  if(edit){
    const node=nodes[edit.node]
    if(!node||!Number.isInteger(edit.node)||edit.node<=0)throw Error('SVG 节点不存在')
    if(edit.text!==undefined){
      if(!['text','tspan'].includes(node.tagName)||node.childNodes.length>1||node.firstChild?.nodeType===1||typeof edit.text!=='string'||edit.text.length>2000)throw Error('请选择单一文字节点')
      node.textContent=edit.text
    }
    for(const key of ['fill','stroke'] as const)if(edit[key]!==undefined){
      if(!paint.test(edit[key]!))throw Error('颜色无效')
      node.setAttribute(key,edit[key]!)
    }
    if(edit.size!==undefined){
      if(!Number.isFinite(edit.size)||edit.size<4||edit.size>512)throw Error('字号无效')
      node.setAttribute('font-size',String(edit.size))
    }
    if(edit.dx!==undefined||edit.dy!==undefined){
      const {dx=0,dy=0}=edit
      if(![dx,dy].every(value=>Number.isFinite(value)&&Math.abs(value)<=16384))throw Error('节点偏移无效')
      node.setAttribute('transform','translate('+dx+' '+dy+') '+(node.getAttribute('transform')??''))
    }
  }
  root.setAttribute('xmlns','http://www.w3.org/2000/svg')
  if(!box)root.setAttribute('viewBox','0 0 '+width+' '+height)
  const scale=Math.min(1,4096/Math.max(width,height))
  root.setAttribute('width',String(width*scale));root.setAttribute('height',String(height*scale))
  const xml=new XMLSerializer().serializeToString(root)
  const bytes=new TextEncoder().encode(xml)
  if(bytes.length>1500000)throw Error('SVG 超过 1.5 MB')
  let binary=''
  for(let offset=0;offset<bytes.length;offset+=8192)binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192))
  const picture:Picture={data:vectorPrefix+btoa(binary),ratio:width/height}
  return {picture,xml,width,height,nodes}
}
