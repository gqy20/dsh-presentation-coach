import {attrOf,collectDescendants,findDescendant,firstChild} from './xml'
import type {Animation,AnimationEffect,AnimationDirection} from '../studio/animations'
import type {ShapeModel} from './deck'

export type ImportedEffect=Animation&{officePart?:{build:'series'|'category';index:number}}
const presets:Record<string,Record<number,AnimationEffect>>={
  entr:{1:'appear',2:'fly',10:'fade',22:'wipe',23:'zoom'},
  exit:{1:'disappear',2:'flyOut',10:'fadeOut',22:'wipeOut',23:'zoomOut'},
  emph:{6:'pulse',8:'spin',26:'blink'}
}
const fly:Record<number,AnimationDirection>={1:'top',2:'right',4:'bottom',8:'left'}
const wipe:Record<number,AnimationDirection>={1:'bottom',2:'left',4:'top',8:'right'}

// Interpret a bounded subset of the main sequence. Never evaluate OOXML formulas or actions.
export function readAnimations(root:Element,shapes:readonly ShapeModel[]){
  const timing=firstChild(root,'timing')
  if(!timing)return {}
  const animations:ImportedEffect[]=[]
  const nodes=collectDescendants(timing,'cTn')
  const main=nodes.find(n=>attrOf(n,'nodeType')==='mainSeq')
  let partial=nodes.some(n=>attrOf(n,'nodeType')==='interactiveSeq')
  const targets=new Map(shapes.map(s=>[s.motionId,s]))
  for(const n of collectDescendants(main,'cTn')){
    if(!attrOf(n,'presetID'))continue
    if(animations.length>=256){partial=true;break}
    const kind=attrOf(n,'presetClass')??''
    const effect=Object.hasOwn(presets,kind)?presets[kind][Number(attrOf(n,'presetID'))]:undefined
    const dest=findDescendant(n,'spTgt')
    const id=attrOf(dest,'spid')
    const shape=targets.get('office-'+id)
    if(!effect||!shape?.motionId||shape.kind==='text'&&shape.unavailable){partial=true;continue}
    const type=attrOf(n,'nodeType')
    const a:ImportedEffect={target:shape.motionId,effect,trigger:type==='withEffect'?'with':type==='afterEffect'?'after':'click'}
    const p=firstChild(findDescendant(dest,'txEl'),'pRg')
    let paragraphs:number[]|undefined
    if(p){
      const start=Number(attrOf(p,'st')),end=Number(attrOf(p,'end'))
      if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||shape.kind!=='text'||shape.chart||shape.rows){partial=true;continue}
      paragraphs=shape.paragraphs.map((p,i)=>p.sourceIndex??i).filter(i=>i>=start&&i<=end)
      if(!paragraphs.length||animations.length+paragraphs.length>256){partial=true;continue}
    }
    const chart=findDescendant(dest,'chart')
    const build=attrOf(chart,'bldStep')
    if((build==='series'||build==='category')&&shape.kind==='text'&&shape.chart){
      const c=shape.chart
      const index=Number(attrOf(chart,build+'Idx'))
      const count=build==='series'?c.series.length:c.labels.length
      if(!Number.isInteger(index)||index<0||index>=count){partial=true;continue}
      const reverse=build==='category'&&(c.chartType==='bar'||c.chartType==='stacked')
      a.officePart={build,index:reverse?count-1-index:index}
    }
    const sub=Number(attrOf(n,'presetSubtype'))
    if(effect.startsWith('fly')||effect.startsWith('wipe'))a.direction=(effect.startsWith('fly')?fly:wipe)[sub]??'left'
    const dur=Math.max(0,...collectDescendants(n,'cTn').slice(0,128).map(t=>
      (Number(attrOf(t,'dur'))||0)*(attrOf(t,'autoRev')==='1'?2:1)))
    const delay=Number(attrOf(firstChild(firstChild(n,'stCondLst'),'cond'),'delay'))
    const repeat=Number(attrOf(n,'repeatCount'))/1000
    if(dur>0)a.duration=Math.min(60,dur*(attrOf(n,'autoRev')==='1'?2:1)/1000)
    if(delay>0)a.delay=Math.min(60,delay/1000)
    if(repeat>1)a.repeat=Math.min(20,repeat)
    if(paragraphs)paragraphs.forEach((i,j)=>animations.push({...a,target:a.target+'-p'+i,trigger:j?'with':a.trigger}))
    else animations.push(a)
  }
  return {animations,partialMotion:partial||!animations.length}
}
