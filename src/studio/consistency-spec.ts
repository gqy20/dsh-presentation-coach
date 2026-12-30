import {systemFor} from './systems'
import type {Design} from './design'

// Coordinates refer to the editable 1280 × 720 canvas, in CSS pixels.
export type ConsistencySpec={
  margin:number;titleY:number;titleSize:number;titleFont:string;subtitleY:number
  ruleY:number;ruleHeight:number;ruleColor:string;lightRuleColor:string;gap:number
  summaryY:number;summaryHeight:number;summaryFont:string;summarySize:number;summaryAlign:'left'|'center'|'right'
}
const defaults:ConsistencySpec={
  margin:64,titleY:40,titleSize:52,titleFont:'Songti SC',subtitleY:119,
  ruleY:626,ruleHeight:2,ruleColor:'4A5F5E',lightRuleColor:'B8C3C1',gap:28,
  summaryY:651,summaryHeight:36,summaryFont:'PingFang SC',summarySize:28,summaryAlign:'center',
}
const limits={margin:[0,240],titleY:[0,100],titleSize:[20,80],subtitleY:[48,192],
  ruleY:[500,680],ruleHeight:[1,8],gap:[0,96],summaryY:[510,700],summaryHeight:[18,90],summarySize:[14,56]}

export function dark(hex:string){
  const [r,g,b]=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16))
  return .2126*r+.7152*g+.0722*b<140
}

export function checkConsistency(value:unknown):void{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('design.consistency 须为排版规范对象')
  for(const [key,v] of Object.entries(value)){
    const name='design.consistency.'+key
    if(Object.hasOwn(limits,key)){
      const [lo,hi]=limits[key as keyof typeof limits]
      if(typeof v!=='number'||!Number.isInteger(v)||v<lo||v>hi)throw Error(`${name} 须为 ${lo}–${hi} 的整数`)
    }else if(key==='titleFont'||key==='summaryFont'){
      if(typeof v!=='string'||!/^[-\p{L}\p{N} ._]{1,80}$/u.test(v)||!v.trim())throw Error(name+' 字体名称无效')
    }else if(key==='ruleColor'||key==='lightRuleColor'){
      if(typeof v!=='string'||!/^[0-9A-F]{6}$/i.test(v))throw Error(name+' 须为六位十六进制色值')
    }else if(key==='summaryAlign'){
      if(typeof v!=='string'||!['left','center','right'].includes(v))throw Error(name+' 仅支持 left、center、right')
    }else throw Error('未知排版参数 '+name)
  }
  const s={...defaults,...value}
  if(s.titleY+s.titleSize*1.24>s.subtitleY)throw Error('design.consistency.subtitleY 与标题区域重叠')
  if(s.ruleY+s.ruleHeight>=s.summaryY)throw Error('design.consistency.summaryY 须位于横线下方')
  if(s.summaryY+s.summaryHeight>720||s.summaryHeight<s.summarySize*1.2)throw Error('design.consistency.summaryHeight 不足或结论超出画布')
}

export function consistencySpec(design?:Design):ConsistencySpec{
  const visual=design?.visual
  const s=systemFor(visual)
  return {...defaults,margin:visual?.composition?.margin??s?.margin??defaults.margin,
    titleFont:visual?.typography?.display??s?.display??defaults.titleFont,
    summaryFont:visual?.typography?.body??defaults.summaryFont,...design?.consistency}
}
