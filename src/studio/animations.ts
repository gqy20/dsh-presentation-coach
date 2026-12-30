import {hasFocus} from './story-motion'
import type {Element} from './geometry'
import {CoachError} from '../issues'

export const animationEffects={appear:'出现',fade:'淡入',fly:'飞入',wipe:'擦除',zoom:'放大',spin:'旋转',pulse:'呼吸',blink:'闪烁',fadeOut:'淡出',disappear:'消失',flyOut:'飞出',wipeOut:'擦除退出',zoomOut:'缩小退出'} as const
export type AnimationEffect=keyof typeof animationEffects
export const animationTriggers={click:'单击',with:'与上一同时',after:'上一之后'} as const
export type AnimationTrigger=keyof typeof animationTriggers
export const animationDirections={left:'从左',right:'从右',top:'从上',bottom:'从下'} as const
export type AnimationDirection=keyof typeof animationDirections
// target is a composed element id (text-…, image-…, chart-…, table-…, rect-…, vector-…).
export type Animation={target:string;effect:AnimationEffect;trigger?:AnimationTrigger;direction?:AnimationDirection;duration?:number;delay?:number;repeat?:number;build?:'one'|'series'|'category'|'focus'}

export const directional=(effect:AnimationEffect)=>['fly','wipe','flyOut','wipeOut'].includes(effect)

export const phase=(effect:AnimationEffect)=>effect==='disappear'||effect.endsWith('Out')?2:['spin','pulse','blink'].includes(effect)?1:0

export function compatibleEffect(list:Animation[],index:number,effect:AnimationEffect){
  return list.every((item,i)=>item.target!==list[index].target||i===index||phase(item.effect)===1&&phase(effect)===1||
    (i<index?phase(item.effect)<phase(effect):phase(item.effect)>phase(effect)))
}

export function pageTimeline(list:Animation[],items:Element[]){
  return timeline(list,a=>{
    const item=items.find(i=>i.id===a.target)
    if(a.build==='focus')return item?.kind==='chart'&&hasFocus(item)?2:1
    return item?.kind==='chart'?(a.build==='series'?item.series.length:item.labels.length):1
  })
}

// Each click starts a local clock. Parallel effects share an origin, after waits for the longest.
export function timeline(list:Animation[],parts:(a:Animation)=>number=()=>1){
  let group=0,origin=0,end=0
  return list.flatMap((a,index)=>{
    const count=phase(a.effect)===0&&a.build&&a.build!=='one'?Math.max(1,parts(a)):1
    return Array.from({length:count},(_,part)=>{
      if(!group||part||!a.trigger||a.trigger==='click'){group++;origin=end=0}
      else if(a.trigger==='after')origin=end
      const start=origin+Math.round((a.delay??0)*1000)
      const duration=Math.round((a.duration??.5)*1000)*(a.repeat??1)
      end=Math.max(end,start+duration)
      return {...a,index,group,start,durationMs:duration,part:count>1?part:undefined}
    })
  })
}

export function checkAnimations(input:unknown):Animation[]{
  if(!Array.isArray(input)||!input.length||input.length>32)throw new CoachError('INVALID_ANIMATION','animations 须为 1–32 项的数组',{field:'animations'})
  const seen=new Map<string,number>()
  return input.map((item,index)=>{
    const field='animations.'+index
    if(!item||typeof item!=='object'||Array.isArray(item))throw new CoachError('INVALID_ANIMATION','每项动画须为对象',{field})
    const a=item as Record<string,unknown>
    if(Object.keys(a).some(k=>!['target','effect','trigger','direction','duration','build','repeat','delay'].includes(k)))throw new CoachError('INVALID_ANIMATION','动画只接受 target、effect、trigger、direction、duration、build、delay、repeat',{field})
    if(typeof a.target!=='string'||!/^(text|image|chart|table|rect|vector)-[\w-]{1,100}$/.test(a.target))throw new CoachError('INVALID_ANIMATION','动画目标须为元素 id',{field})
    if(typeof a.effect!=='string'||!Object.hasOwn(animationEffects,a.effect))throw new CoachError('INVALID_ANIMATION','效果可选 '+Object.keys(animationEffects).join('、'),{field})
    const effect=a.effect as AnimationEffect
    if(a.trigger!==undefined&&(typeof a.trigger!=='string'||!Object.hasOwn(animationTriggers,a.trigger)))throw new CoachError('INVALID_ANIMATION','触发可选 '+Object.keys(animationTriggers).join('、'),{field})
    if(a.direction!==undefined&&(typeof a.direction!=='string'||!Object.hasOwn(animationDirections,a.direction)))throw new CoachError('INVALID_ANIMATION','方向可选 '+Object.keys(animationDirections).join('、'),{field})
    if(a.direction!==undefined&&!directional(effect))throw new CoachError('INVALID_ANIMATION','只有飞入和擦除支持方向',{field})
    if(a.duration!==undefined&&(typeof a.duration!=='number'||!Number.isFinite(a.duration)||a.duration<.25||a.duration>3))throw new CoachError('INVALID_ANIMATION','时长须为 0.25–3 秒',{field})
    if(a.delay!==undefined&&(typeof a.delay!=='number'||!Number.isFinite(a.delay)||a.delay<0||a.delay>30))throw new CoachError('INVALID_ANIMATION','延迟须为 0–30 秒',{field})
    if(a.repeat!==undefined&&(typeof a.repeat!=='number'||!Number.isInteger(a.repeat)||a.repeat<1||a.repeat>20))throw new CoachError('INVALID_ANIMATION','重复次数须为 1–20',{field})
    if(a.build!==undefined&&!['one','series','category','focus'].includes(a.build as string))throw new CoachError('INVALID_ANIMATION','build 可选 one、series、category、focus',{field})
    const stage=phase(effect)
    if((seen.get(a.target)??-1)>=stage&&!(stage===1&&seen.get(a.target)===1))throw new CoachError('INVALID_ANIMATION','同一元素请按入场、强调、退出排列，可连续添加多个强调效果',{field})
    if(a.build&&a.build!=='one'&&(stage!==0||!a.target.startsWith('chart-')))throw new CoachError('INVALID_ANIMATION','只有图表入场可按系列或类别播放',{field})
    seen.set(a.target,stage)
    // PowerPoint's main sequence must start with a click effect.
    const trigger=index===0?'click':(a.trigger as AnimationTrigger|undefined)??'click'
    return {target:a.target,effect,trigger,...(a.delay!==undefined&&{delay:a.delay}),...(a.repeat!==undefined&&{repeat:a.repeat}),...(a.direction!==undefined?{direction:a.direction as AnimationDirection}:{}),
      ...(a.duration!==undefined?{duration:a.duration}:{}),...(a.build!==undefined?{build:a.build as 'one'|'series'|'category'|'focus'}:{})}
  })
}
