import type {Animation,AnimationDirection,AnimationTrigger} from './animations'
import {animationDirections,animationEffects,animationTriggers,directional} from './animations'
import type {Page} from './model'
import type {Element} from './geometry'

type Props={page:Page;items:Element[];update:(diff:Partial<Page>)=>void;play:()=>void;playing:boolean}
const kindNames:Record<string,string>={text:'文字',image:'图片',chart:'图表',rect:'色块',table:'表格'}

export function elementLabel(items:Element[],id:string){
  const item=items.find(i=>i.id===id)
  if(!item)return id
  const kind=kindNames[item.kind]??item.kind
  const text=item.kind==='text'?item.value:item.kind==='image'?'图片':item.kind==='chart'?item.name:item.kind==='table'?'表格':''
  return kind+(text?' · '+text.slice(0,14):'')
}

export function AnimationPanel({page,items,update,play,playing}:Props){
  const list=page.animations??[]
  const set=(next:Animation[])=>update({animations:next.length?next:undefined})
  const change=(index:number,patch:Partial<Animation>)=>set(list.map((a,i)=>i===index?{...a,...patch}:a))
  if(!list.length)return null
  return <div className="draft-animations" role="group" aria-label="本页动画">
    <div className="draft-animations-head"><span>本页动画 · {list.length} 个效果</span>
      <button type="button" className="draft-play" aria-pressed={playing} onClick={play}>{playing?'播放中…':'▶ 播放本页'}</button></div>
    <ol>{list.map((a,index)=>{
      const effect=animationEffects[a.effect]
      return <li key={a.target}>
        <span className="draft-animation-index">{index+1}</span>
        <span className="draft-animation-target" title={a.target}>{elementLabel(items,a.target)}</span>
        <span className="draft-animation-effect">{effect}{directional(a.effect)?' · '+(animationDirections[a.direction??'left']):''}</span>
        <select aria-label={'第 '+(index+1)+' 个动画的触发方式'} value={a.trigger??'click'} disabled={index===0}
          onChange={e=>change(index,{trigger:e.target.value as AnimationTrigger})}>
          {Object.entries(animationTriggers).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
        {directional(a.effect)&&<select aria-label={'第 '+(index+1)+' 个动画的方向'} value={a.direction??'left'}
          onChange={e=>change(index,{direction:e.target.value as AnimationDirection})}>
          {Object.entries(animationDirections).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>}
        <input aria-label={'第 '+(index+1)+' 个动画的时长（秒）'} type="number" min="0.25" max="3" step="0.25" key={'dur'+index+(a.duration??'')}
          defaultValue={a.duration??0.5} onBlur={e=>{const v=e.target.valueAsNumber;if(v&&(a.duration??0.5)!==v)change(index,{duration:v})}}
          onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/>
        <select aria-label={'第 '+(index+1)+' 个动画的效果'} value={a.effect} onChange={e=>change(index,{effect:e.target.value as Animation['effect'],direction:undefined})}>
          {Object.entries(animationEffects).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
        <button type="button" aria-label={'移除第 '+(index+1)+' 个动画'} onClick={()=>set(list.filter((_,i)=>i!==index))}>×</button>
      </li>
    })}</ol>
  </div>
}
