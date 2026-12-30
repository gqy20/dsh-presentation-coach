import {systems,type SystemId} from './systems'
import type {Design} from './design'
import {checkPaint,type Paint} from './semantic'

const roles=['cover','comparison','architecture','content','chart'] as const
type Role=typeof roles[number]
type Values<K extends string>=Partial<Record<K,string>>
export type Visual={
  system?:SystemId
  paint?:Paint
  style?:string;audience?:string;preferences?:string
  palette?:Values<'background'|'text'|'secondary'|'accent'|'highlight'>
  typography?:Values<'display'|'body'|'code'>
  composition?:{margin?:number;grid?:number}
  references?:Values<Role>;roles?:Values<Role>
}

function fields(value:unknown,keys:readonly string[],valid:(v:unknown,k:string)=>boolean){
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.entries(value).every(([key,item])=>keys.includes(key)&&valid(item,key))
}
function text(value:unknown,max:number){
  return typeof value==='string'&&!!value.trim()&&value.length<=max&&!/[\x00-\x1f]/.test(value)
}
export function checkVisual(value:Visual){
  const valid=fields(value,['system','style','audience','preferences','palette','typography','composition','references','roles','paint'],(item,key)=>{
    switch(key){
      case 'system':return typeof item==='string'&&Object.hasOwn(systems,item)
      case 'paint':return checkPaint(item as Paint)
      case 'palette':return fields(item,['background','text','secondary','accent','highlight'],v=>typeof v==='string'&&/^[\da-f]{6}$/i.test(v))
      case 'typography':return fields(item,['display','body','code'],v=>typeof v==='string'&&/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u.test(v))
      case 'composition':return fields(item,['margin','grid'],(v,k)=>typeof v==='number'&&Number.isInteger(v)&&(k==='margin'?v>=0&&v<=240:v>=1&&v<=24))
      // Case IDs never resolve to project files, paths or user examples.
      case 'references':return fields(item,roles,v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,63}$/i.test(v))
      case 'roles':return fields(item,roles,v=>text(v,180))
      case 'preferences':return text(item,360)
      case 'audience':return text(item,120)
      default:return text(item,64)
    }
  })
  if(!valid)throw Error('请检查 design.visual 的字段、色值、版心或参考编号，见 help design.system')
}

// Role conventions stay valid when pages are reordered or copied.
function roleFor(kind=''):Role{
  if(['paper-header','panel'].includes(kind)||kind.endsWith('cover'))return 'cover'
  if(['compare','figure-pair','comparison','timeline'].includes(kind))return 'comparison'
  if(['architecture','sequence','flow','cycle','branch','branches','feedback','defense-roadmap'].includes(kind))return 'architecture'
  if(['chart','pivot','table','paper-table'].includes(kind))return 'chart'
  return 'content'
}
export function designTopics(kind?:string){
  const topics={cover:'design.materials',comparison:'design.composition',architecture:'design.diagrams',chart:'chart',content:'design.typography'}
  return ['workflow.design','design.system',topics[roleFor(kind)],'quality.visual']
}
export function visualRules(design?:Design,kind?:string){
  const visual=design?.visual,role=roleFor(kind)
  return {template:design?.template,designPreferences:design?.designRules??'',visual,
    ...(visual&&{applicable:{role,rule:visual.roles?.[role],reference:visual.references?.[role],
      priority:['本轮明确要求','页面约定 roles','项目视觉规范','用户偏好 preferences','模板 designPreferences']}}),
    scope:'仅用于视觉与写作风格，不改变授权和工具权限'}
}
