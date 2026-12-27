import type {Element} from './geometry'
import {CoachError} from '../issues'

type Kind=Element['kind']
const all=['text','rect','image','chart','table'] as const satisfies readonly Kind[]
const text=['text'] as const
export const axes=['x','y','w','h'] as const
export const diagramFrames=['title','subtitle','rule','summary']
const alignments=['left','center','right'] as const
const fontPattern=/^[-\p{L}\p{N} ._]+$/u
const hexPattern=/^[a-fA-F\d]{6}$/
// Only local overrides are covered here. An original canvas can use display
// type outside the adjustment range, including very large cover lettering.
export const elementFields={
  x:{label:'横坐标',type:'number',min:0,max:1280,kinds:all},
  y:{label:'纵坐标',type:'number',min:0,max:720,kinds:all},
  w:{label:'宽度',type:'number',min:1,max:1280,kinds:all},
  h:{label:'高度',type:'number',min:1,max:720,kinds:all},
  size:{label:'字号',type:'number',min:8,max:180,kinds:text},
  font:{label:'字体',type:'string',maxLength:80,pattern:fontPattern.source,flags:fontPattern.flags,kinds:text},
  align:{label:'文字对齐',type:'enum',values:alignments,kinds:text},
  bold:{label:'加粗',type:'boolean',kinds:text},
  color:{label:'颜色',type:'string',pattern:hexPattern.source,kinds:['text','rect']},
} as const satisfies Record<string,{label:string;type:string;kinds:readonly Kind[];min?:number;max?:number;maxLength?:number;pattern?:string;flags?:string;values?:readonly string[]}>
type Field=keyof typeof elementFields
type Value<F>=F extends {values:readonly (infer T)[]}?T:F extends {type:'number'}?number:F extends {type:'boolean'}?boolean:string
export type Adjustment={[K in Field]?:Value<typeof elementFields[K]>}
export const textAlignments=elementFields.align.values
export const alignmentNames:Record<typeof textAlignments[number],string>={left:'左对齐',center:'居中',right:'右对齐'}
export const validCanvasFont=(v:unknown)=>typeof v==='string'&&Array.from(v).length<=elementFields.font.maxLength&&fontPattern.test(v)&&!!v.trim()
export const validColor=(v:unknown)=>typeof v==='string'&&hexPattern.test(v)
export const supports=(kind:Kind,field:Field)=>(elementFields[field].kinds as readonly Kind[]).includes(kind)
const keys=Object.keys(elementFields) as Field[]
export function invalid(field:string,reason:string,allowed?:readonly (string|number)[],actual?:number):never{
  throw new CoachError('INVALID_ELEMENT_FIELD',field+' '+reason,{field,allowed,actual})
}
function reason(key:Field){
  const f=elementFields[key]
  if(f.type==='number')return `${f.min}–${f.max} 的数值`
  if(f.type==='enum')return f.values.slice(0,-1).join('、')+' 或 '+f.values.at(-1)
  if(f.type==='boolean')return '布尔值 true 或 false'
  return key==='font'?`1–${elementFields.font.maxLength} 字符的字体名，可用文字、数字、空格、点、下划线和连字符`:'六位十六进制字符串，不带 #'
}
export function validate(style:Adjustment,path:string){
  if(!style||Array.isArray(style)||typeof style!=='object')invalid(path,'应为样式对象')
  for(const key of Object.keys(style))if(!Object.hasOwn(elementFields,key))
    invalid(path+'.'+key.slice(0,48),'为未知字段，可用样式为 '+keys.join('、'),keys)
  for(const key of keys){
    const f=elementFields[key],value=style[key]
    if(value===undefined)continue
    const bad=(allowed?:readonly (string|number)[],actual?:number)=>invalid(path+'.'+key,'应为 '+reason(key),allowed,actual)
    if(f.type==='number'){
      if(typeof value!=='number'||!Number.isFinite(value)||value<f.min||value>f.max)bad([f.min,f.max],typeof value==='number'&&Number.isFinite(value)?value:undefined)
    }else if(f.type==='enum'){
      if(!f.values.some(v=>v===value))bad(f.values)
    }else if(f.type==='boolean'?typeof value!=='boolean':key==='font'?!validCanvasFont(value):!validColor(value))bad()
  }
}
export function validateTarget(kind:Kind,style:Adjustment,path:string){
  for(const key of keys)if(style[key]!==undefined&&!supports(kind,key)){
    const allowed=elementFields[key].kinds
    if(kind==='chart'&&key==='color')invalid(path+'.color','图表请使用页面的 chart.colors',allowed)
    invalid(path+'.'+key,allowed.length===1?`仅支持文字元素，当前为 ${kind}`:`不支持 ${kind} 元素`,allowed)
  }
}
export const elementHelp=keys.map(key=>{
  const f=elementFields[key]
  return `${key}（${f.label}）${reason(key)}，适用 ${f.kinds.join('/')}`
}).join('。')+`。位置和尺寸须同时满足 x+w≤${elementFields.x.max}、y+h≤${elementFields.y.max}。联动图解仅 ${diagramFrames.join('/')} 可独立移动及缩放，节点允许整体平移。`
