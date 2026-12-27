export const directions={top:'上图下文',auto:'按比例自动',left:'左图右文',right:'左文右图'}
export const bulletShapes={circle:'实心圆',diamond:'菱形',square:'方形',dash:'短横线',none:'隐藏'}
export type BulletStyle={bulletShape?:keyof typeof bulletShapes;bulletSize?:number;bulletGap?:number}
export function checkBullet(b:BulletStyle){
  if(b.bulletShape!==undefined&&(typeof b.bulletShape!=='string'||!Object.hasOwn(bulletShapes,b.bulletShape)))throw Error('未知项目符号')
  if(b.bulletSize!==undefined&&(!Number.isInteger(b.bulletSize)||b.bulletSize<20||b.bulletSize>80))throw Error('项目符号大小应为 20–80%')
  if(b.bulletGap!==undefined&&(!Number.isInteger(b.bulletGap)||b.bulletGap<4||b.bulletGap>40))throw Error('项目符号间距应为 4–40 px')
}
export type TableAlign='left'|'center'|'right'
export type TableOptions={
  width?:number|'auto';density?:'compact'|'standard'|'loose';rowHeight?:number
  paddingX?:number;paddingY?:number;fontSize?:number;columns?:number[]
  headerAlign?:TableAlign|'follow';cellAlign?:(TableAlign|'auto')[];gap?:number
  firstBold?:boolean;headerBold?:boolean;tableStyle?:'three'|'rows'
}
const limits={width:[30,90],rowHeight:[20,180],fontSize:[14,32],paddingX:[0,40],paddingY:[0,36],gap:[0,96]}
export function checkTable(t:TableOptions){
  if(!t||typeof t!=='object'||Array.isArray(t))throw Error('table 应为表格设置对象')
  for(const [key,v] of Object.entries(t)){
    if(key==='width'&&v==='auto')continue
    if(Object.hasOwn(limits,key)){
      const [min,max]=limits[key as keyof typeof limits]
      if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max)throw Error('table.'+key+' 须为 '+min+'–'+max+' 的整数')
    }else if(key==='columns'||key==='cellAlign'){
      if(!Array.isArray(v)||!v.length||v.length>10||v.some(x=>key==='columns'?(typeof x!=="number"||!Number.isFinite(x)||x<=0||x>1000):typeof x!=='string'||!['left','center','right','auto'].includes(x)))throw Error('table.'+key+' 列设置无效')
    }else if(key==='density'){
      if(!['compact','standard','loose'].includes(String(v))||typeof v!=='string')throw Error('表格疏密设置无效')
    }else if(['firstBold','headerBold','tableStyle','headerAlign'].includes(key))designOf({[key]:v})
    else throw Error('未知表格参数 '+key)
  }
}
import {validateCitations,type CitationDesign} from './citations'
import {checkFonts,type FontOptions} from './mixed-fonts'
export type Brand={organization?:string;logo?:string;background?:string}
export const brandRoles=['logo','background'] as const
export function brandOf(b:Brand){
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['organization',...brandRoles].includes(k))||
    b.organization!==undefined&&(typeof b.organization!=='string'||b.organization.length>80||/[\x00-\x1f]/.test(b.organization))||
    brandRoles.some(k=>b[k]!==undefined&&(typeof b[k]!=='string'||!/^assets\/[a-zA-Z0-9_-]{1,128}\.(png|gif|jpg|jpeg|svg)$/i.test(b[k]!))))throw Error('课程品牌信息无效')
  return b
}
export const defenseFields={type:'答辩类型',titleEn:'英文标题',presenter:'答辩人',advisor:'指导老师',date:'答辩日期',degree:'年级与学位',department:'培养单位'}
export const headerModes={brand:'品牌色块',part:'简洁 Part',number:'章.节',none:'无编号'}
export const pageHeaders={...headerModes,title:'标题入色块'}
export type Defense=Partial<Record<keyof typeof defenseFields,string>>&{color?:string;prefix?:keyof typeof headerModes}
import {checkScale,type Scale} from "./type-scale"
import {checkVisual,type Visual} from './visual'
import {checkConsistency,type ConsistencySpec} from './consistency-spec'
export {visualRules,designTopics,type Visual} from './visual'
export type Design={visual?:Visual;scale?:Scale;consistency?:Partial<ConsistencySpec>}&FontOptions&BulletStyle&CitationDesign&{defense?:Defense;brand?:Brand;template?:string;designRules?:string;table?:TableOptions;topSource?:boolean;tableStyle?:'three'|'rows';headerAlign?:TableAlign|'follow';cellAlign?:TableAlign|'auto';firstBold?:boolean;headerBold?:boolean;figureGap?:number;tableGap?:number;emphasis?:boolean;numbering?:boolean;direction?:keyof typeof directions;share?:number;bullets?:boolean;align?:'left'|'center'}
export function designOf(value:Design):Design{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['consistency','visual','scale','defense','brand','template','designRules','latinFont','latinScale','codeFont','bulletShape','bulletSize','bulletGap','references','citationFormat','citationTemplate','table','topSource','tableStyle','headerAlign','cellAlign','firstBold','headerBold','tableGap','figureGap','emphasis','numbering','direction','share','bullets','align'].includes(k)))throw Error('未知科研排版设置')
  if(value.consistency!==undefined)checkConsistency(value.consistency)
  if(value.visual!==undefined)checkVisual(value.visual)
  if(value.scale!==undefined)checkScale(value.scale)
  const d=value.defense
  if(d!==undefined&&(!d||typeof d!=='object'||Array.isArray(d)||Object.entries(d).some(([k,v])=>
    typeof v!=='string'||(k==='color'?!/^[0-9a-f]{6}$/i.test(v):k==='prefix'?!Object.hasOwn(headerModes,v):
    !Object.hasOwn(defenseFields,k)||v.length>(k==='titleEn'?220:80)||/[\x00-\x1f]/.test(v)))))throw Error('请检查答辩字段、颜色与编号模式')
  if(value.brand!==undefined)brandOf(value.brand)
  if(value.template!==undefined&&(typeof value.template!=='string'||!/^[a-z][a-z0-9-]{0,63}$/.test(value.template)))throw Error('模板编号无效')
  if(value.designRules!==undefined&&(typeof value.designRules!=='string'||value.designRules.length>1800))throw Error('设计规则最多 1800 字')
  checkFonts(value)
  checkBullet(value)
  validateCitations(value)
  if(value.table!==undefined){
    checkTable(value.table)
    if(Object.keys(value.table).some(k=>!['density','width','paddingX','paddingY','rowHeight','fontSize'].includes(k)))throw Error('全稿 table 仅支持尺寸和疏密，列设置请放在单页')
  }
  const {direction,share,bullets,align}=value
  if(value.numbering!==undefined&&typeof value.numbering!=='boolean'||direction!==undefined&&(typeof direction!=='string'||!Object.hasOwn(directions,direction))||
    share!==undefined&&(!Number.isInteger(share)||share<40||share>75)||
    bullets!==undefined&&typeof bullets!=='boolean'||align!==undefined&&!['left','center'].includes(align))throw Error('科研排版参数无效，图片宽度须为 40–75 的整数')
  const alignments=['left','center','right']
  if(value.headerAlign!==undefined&&![...alignments,'follow'].includes(value.headerAlign)||
    value.cellAlign!==undefined&&![...alignments,'auto'].includes(value.cellAlign)||
    [value.tableGap,value.figureGap].some(gap=>gap!==undefined&&(!Number.isInteger(gap)||gap<0||gap>96))||
    value.tableStyle!==undefined&&!['three','rows'].includes(value.tableStyle)||
    [value.topSource,value.firstBold,value.headerBold,value.emphasis].some(v=>v!==undefined&&typeof v!=='boolean'))throw Error('表格设置无效')
  return {...value}
}
