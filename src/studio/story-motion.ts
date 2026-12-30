import type {Animation} from './animations'
import type {Element} from './geometry'
import type {Page} from './model'
import {storyStats,type Chart} from './chart-story'

export function hasFocus(chart:Chart){
  if(!chart.story)return false
  const stats=storyStats(chart)
  return stats.focus>=0||!!stats.interval
}
export function storyMotion(page:Page,items:Element[],duration=.5):Page{
  if(page.animations?.length||page.effect==='appear'||page.clip)return page
  const chart=items.find(n=>n.kind==='chart')
  const animations:Animation[]=[]
  if(chart?.id){
    const focus=hasFocus(chart)
    const wipe=chart.chartType==='line'||chart.chartType==='difference'||chart.chartType==='confidence'
    animations.push({target:chart.id,trigger:'click',effect:wipe?'wipe':'fade',duration,
      ...(wipe&&{direction:'left'}),build:focus?'focus':'one'})
  }else if(page.canvas?.diagram){
    for(const item of items){
      if(item.id&&item.kind==='text'&&item.id.includes('-canvas-')&&item.role!=='title'&&animations.length<8)
        animations.push({target:item.id,trigger:animations.length?'after':'click',effect:'fade',duration:.3})
    }
  }
  if(!animations.length)return page
  return {...page,animations}
}
