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
export type Design=FontOptions&BulletStyle&CitationDesign&{table?:TableOptions;topSource?:boolean;tableStyle?:'three'|'rows';headerAlign?:TableAlign|'follow';cellAlign?:TableAlign|'auto';firstBold?:boolean;headerBold?:boolean;figureGap?:number;tableGap?:number;emphasis?:boolean;numbering?:boolean;direction?:keyof typeof directions;share?:number;bullets?:boolean;align?:'left'|'center'}
export function designOf(value:Design):Design{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['latinFont','latinScale','codeFont','bulletShape','bulletSize','bulletGap','references','citationFormat','citationTemplate','table','topSource','tableStyle','headerAlign','cellAlign','firstBold','headerBold','tableGap','figureGap','emphasis','numbering','direction','share','bullets','align'].includes(k)))throw Error('未知科研排版设置')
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
