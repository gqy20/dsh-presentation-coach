import {supportsParts} from './chart-story'
import {hasFocus} from './story-motion'
import {useState,type PointerEvent} from 'react'
import type {Animation,AnimationDirection,AnimationTrigger} from './animations'
import {compatibleEffect,pageTimeline,phase,animationDirections,animationEffects,animationTriggers,directional} from './animations'
import type {Page} from './model'
import type {Element} from './geometry'

type Props={page:Page;items:Element[];update:(diff:Partial<Page>)=>void;play:()=>void;playing:boolean;step:()=>void;manual:boolean}
const kindNames:Record<string,string>={text:'文字',image:'图片',chart:'图表',rect:'色块',table:'表格'}

export function elementLabel(items:Element[],id:string){
  const item=items.find(i=>i.id===id)
  if(!item)return id
  const kind=kindNames[item.kind]??item.kind
  const text=item.kind==='text'?item.value:item.kind==='chart'?item.name:''
  return kind+(text?' · '+text.slice(0,14):'')
}

export function AnimationPanel({page,items,update,play,playing,step,manual}:Props){
  const [drag,setDrag]=useState<{index:number;x:number;rate:number;field:'delay'|'duration';value:number;span:number}|null>(null)
  const list=page.animations??[]
  const [selected,select]=useState(0)
  const set=(next:Animation[])=>update({animations:next.length?next.map((a,i)=>i?a:{...a,trigger:'click'}):undefined})
  const move=(index:number,offset:number)=>{
    const next=list.slice()
    const [entry]=next.splice(index,1)
    next.splice(index+offset,0,entry)
    select(index+offset)
    set(next)
  }
  const change=(index:number,patch:Partial<Animation>)=>set(list.map((a,i)=>i===index?{...a,...patch}:a))
  if(!list.length)return null
  const preview=drag?list.map((a,i)=>i===drag.index?{...a,[drag.field]:drag.value}:a):list
  const tracks=pageTimeline(preview,items)
  const span=drag?.span??Math.max(3000,...tracks.map(t=>t.start+t.durationMs+1000))
  function position(e:PointerEvent){
    if(!drag)return
    const {field,index,x,rate}=drag
    const value=(list[index][field]??(field==='delay'?0:.5))+(e.clientX-x)*rate
    return Math.min(field==='delay'?30:3,Math.max(field==='delay'?0:.25,Math.round(value*20)/20))
  }
  function insert(a:Animation,effect:Animation['effect']){
    const next=list.slice()
    const later=list.findIndex(b=>b.target===a.target&&phase(b.effect)>phase(effect))
    const at=later<0?list.map(b=>b.target).lastIndexOf(a.target)+1:later
    next.splice(at,0,{target:a.target,effect,trigger:'after'})
    select(at)
    set(next)
  }
  const index=Math.min(list.length-1,selected)
  const a=list[index]
  const chart=items.find(item=>item.id===a.target&&item.kind==='chart')
  return <div className="draft-animations" role="group" aria-label="本页动画">
    <div className="draft-animations-head"><span>动画 · {list.length}</span>
      <button type="button" className="draft-play" onClick={step}>{manual?'下一步':'分步预览'}</button>
      <button type="button" className="draft-play" aria-pressed={playing} onClick={play}>{playing?'停止':'播放本页'}</button></div>
    <div className="draft-timeline" role="group" aria-label="动画时间轴">
      {tracks.map((t,i)=><button type="button" key={i} aria-pressed={t.index===index} onClick={()=>select(t.index)}
        title={elementLabel(items,t.target)+' · 每次单击重新计时 · ← → 调整延迟'}
        aria-label={`动画 ${t.index+1} · 第 ${t.group} 步 · ${elementLabel(items,t.target)} · ${animationEffects[t.effect]} · 延迟 ${t.delay??0} 秒`}
        onKeyDown={e=>{
          if(drag||!['ArrowLeft','ArrowRight'].includes(e.key))return
          e.preventDefault();e.stopPropagation();select(t.index)
          const delay=Math.max(0,Math.min(30,Math.round((t.delay??0)*10+(e.key==='ArrowRight'?1:-1))/10))
          if(delay!==(t.delay??0))change(t.index,{delay})
        }}>
        <span>第 {t.group} 步 · {animationEffects[t.effect]}</span>
        <span className="draft-track"><i title="拖动调整延迟" style={{left:t.start/span*100+'%',width:t.durationMs/span*100+'%'}}
          onPointerDown={e=>{
            if(e.button!==0||drag)return
            e.preventDefault()
            select(t.index)
            const bar=e.currentTarget,field=e.target===bar?'delay':'duration'
            bar.setPointerCapture(e.pointerId)
            setDrag({index:t.index,x:e.clientX,span,field,value:t[field]??(field==='delay'?0:.5),
              rate:span/1000/bar.parentElement!.clientWidth/(field==='duration'?(t.repeat??1):1)})
          }}
          onPointerMove={e=>{if(drag&&e.currentTarget.hasPointerCapture(e.pointerId))setDrag({...drag,value:position(e)!})}}
          onPointerUp={e=>{if(drag){
            const value=position(e)!
            if(e.clientX!==drag.x&&value!==(list[drag.index][drag.field]??(drag.field==='delay'?0:.5)))change(drag.index,{[drag.field]:value})
            setDrag(null)
          }}}
          onLostPointerCapture={()=>setDrag(null)} onPointerCancel={()=>setDrag(null)}
          onClick={e=>e.preventDefault()}><b title="拖动调整单次时长"/></i></span>
        <span>{t.start/1000}–{(t.start+t.durationMs)/1000}s</span>
      </button>)}
    </div>
    <div className="draft-motion-options" key={a.target+index} role="group" aria-label={'动画 '+(index+1)+' 参数'}>
      <div className="draft-motion-title">
        <span className="draft-animation-target" title={elementLabel(items,a.target)}>{index+1} · {elementLabel(items,a.target)}</span>
        <button type="button" disabled={!index||list[index-1].target===a.target&&!(phase(a.effect)===1&&phase(list[index-1].effect)===1)} aria-label="动画上移" title="动画上移" onClick={()=>move(index,-1)}>↑</button>
        <button type="button" disabled={index===list.length-1||list[index+1].target===a.target&&!(phase(a.effect)===1&&phase(list[index+1].effect)===1)} aria-label="动画下移" title="动画下移" onClick={()=>move(index,1)}>↓</button>
        <button type="button" className="draft-remove-motion" title="移除动画" aria-label={'移除第 '+(index+1)+' 个动画'} onClick={()=>{select(Math.max(0,Math.min(index,list.length-2)));set(list.filter((_,i)=>i!==index))}}>×</button>
      </div>
      <div className="draft-motion-effects">
        <select aria-label={'第 '+(index+1)+' 个动画的触发方式'} value={a.trigger??'click'} disabled={index===0}
          onChange={e=>change(index,{trigger:e.target.value as AnimationTrigger})}>
          {Object.entries(animationTriggers).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
        {directional(a.effect)&&<select aria-label={'第 '+(index+1)+' 个动画的方向'} value={a.direction??'left'}
          onChange={e=>change(index,{direction:e.target.value as AnimationDirection})}>
          {Object.entries(animationDirections).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>}
        <select aria-label={'第 '+(index+1)+' 个动画的效果'} value={a.effect} onChange={e=>change(index,{effect:e.target.value as Animation['effect'],direction:undefined,build:phase(e.target.value as Animation['effect'])?undefined:a.build})}>
          {Object.entries(animationEffects).filter(([key])=>compatibleEffect(list,index,key as Animation['effect'])).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
          {chart?.kind==='chart'&&phase(a.effect)===0&&<label>图表
            <select aria-label={'第 '+(index+1)+' 个动画的图表播放方式'} value={a.build??'one'} onChange={e=>change(index,{build:e.target.value as Animation['build']})}>
              <option value="one">整图</option>
              {hasFocus(chart)&&<option value="focus">先图表，后结论</option>}
              {supportsParts(chart)&&chart.series.length>1&&<option value="series">按系列</option>}
              {supportsParts(chart)&&<option value="category">按类别</option>}
            </select></label>}
      </div>
      <div className="draft-motion-times" onKeyDown={e=>{if(e.key==='Enter'&&e.target instanceof HTMLInputElement)e.target.blur()}}>
          <label>时长 (秒)<input aria-label={'第 '+(index+1)+' 个动画的时长（秒）'} type="number" min="0.25" max="3" step="0.05" key={'dur'+index+(a.duration??'')}
            defaultValue={a.duration??0.5} onBlur={e=>{const v=e.target.valueAsNumber;if(v>=.25&&v<=3){if((a.duration??.5)!==v)change(index,{duration:v})}else e.target.value=String(a.duration??.5)}}/></label>
          <label>延迟 (秒)<input type="number" min={0} max={30} step={.05} key={'delay'+a.delay} defaultValue={a.delay??0}
            onBlur={e=>{const v=e.target.valueAsNumber;if(Number.isFinite(v)&&v>=0&&v<=30&&v!==(a.delay??0))change(index,{delay:v});else e.target.value=String(a.delay??0)}}/></label>
          <label>重复次数<input type="number" min={1} max={20} key={'repeat'+a.repeat} defaultValue={a.repeat??1}
            onBlur={e=>{const v=e.target.valueAsNumber;if(Number.isInteger(v)&&v>=1&&v<=20&&v!==(a.repeat??1))change(index,{repeat:v});else e.target.value=String(a.repeat??1)}}/></label>
      </div>
      {list.length<32&&<div className="draft-motion-add">{(['fade','pulse','fadeOut'] as const).map((effect,k)=>
            (k===1||!list.some(b=>b.target===a.target&&phase(b.effect)===k))&&<button key={effect} type="button" onClick={()=>insert(a,effect)}>＋{['入场','强调','退出'][k]}</button>)}
      </div>}
    </div>
  </div>
}
