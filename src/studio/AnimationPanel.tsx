import {useState,type PointerEvent} from 'react'
import type {Animation,AnimationDirection,AnimationTrigger} from './animations'
import {compatibleEffect,timeline,phase,animationDirections,animationEffects,animationTriggers,directional} from './animations'
import type {Page} from './model'
import type {Element} from './geometry'

type Props={page:Page;items:Element[];update:(diff:Partial<Page>)=>void;play:()=>void;playing:boolean;step:()=>void;manual:boolean}
const kindNames:Record<string,string>={text:'文字',image:'图片',chart:'图表',rect:'色块',table:'表格'}

export function elementLabel(items:Element[],id:string){
  const item=items.find(i=>i.id===id)
  if(!item)return id
  const kind=kindNames[item.kind]??item.kind
  const text=item.kind==='text'?item.value:item.kind==='image'?'图片':item.kind==='chart'?item.name:item.kind==='table'?'表格':''
  return kind+(text?' · '+text.slice(0,14):'')
}

export function AnimationPanel({page,items,update,play,playing,step,manual}:Props){
  const [drag,setDrag]=useState<{index:number;x:number;rate:number;field:'delay'|'duration';value:number;span:number}|null>(null)
  const list=page.animations??[]
  const set=(next:Animation[])=>update({animations:next.length?next.map((a,i)=>i?a:{...a,trigger:'click'}):undefined})
  const move=(index:number,offset:number)=>{
    const next=list.slice()
    const [entry]=next.splice(index,1)
    next.splice(index+offset,0,entry)
    set(next)
  }
  const change=(index:number,patch:Partial<Animation>)=>set(list.map((a,i)=>i===index?{...a,...patch}:a))
  if(!list.length)return null
  const preview=drag?list.map((a,i)=>i===drag.index?{...a,[drag.field]:drag.value}:a):list
  const tracks=timeline(preview,a=>{
    const item=items.find(i=>i.id===a.target)
    return item?.kind==='chart'?(a.build==='series'?item.series.length:item.labels.length):1
  })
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
    set(next)
  }
  return <div className="draft-animations" role="group" aria-label="本页动画">
    <div className="draft-animations-head"><span>本页动画 · {list.length} 个效果</span>
      <button type="button" className="draft-play" onClick={step}>{manual?'下一步':'分步预览'}</button>
      <button type="button" className="draft-play" aria-pressed={playing} onClick={play}>{playing?'停止':'▶ 播放本页'}</button></div>
    <details open className="draft-timeline"><summary>时间轴 · 每次单击重新计时 · 拖动色条调延迟，拖右端调时长</summary>
      {tracks.map((t,i)=><label key={i}>
        <span title={elementLabel(items,t.target)}>第 {t.group} 步 · {t.index+1} {animationEffects[t.effect]}</span>
        <span className="draft-track"><i style={{left:t.start/span*100+'%',width:t.durationMs/span*100+'%'}}
          onPointerDown={e=>{
            if(e.button!==0||drag)return
            e.preventDefault()
            const bar=e.currentTarget,field=e.target===bar?'delay':'duration'
            bar.setPointerCapture(e.pointerId)
            setDrag({index:t.index,x:e.clientX,span,field,value:t[field]??(field==='delay'?0:.5),
              rate:span/1000/bar.parentElement!.clientWidth/(field==='duration'?(t.repeat??1):1)})
          }}
          onPointerMove={e=>{if(drag&&e.currentTarget.hasPointerCapture(e.pointerId))setDrag({...drag,value:position(e)!})}}
          onPointerUp={e=>{if(drag){change(drag.index,{[drag.field]:position(e)});setDrag(null)}}}
          onLostPointerCapture={()=>setDrag(null)} onPointerCancel={()=>setDrag(null)}
          onClick={e=>e.preventDefault()}><b title="拖动调整单次时长"/></i></span>
        <span>{t.start/1000}–{(t.start+t.durationMs)/1000}s</span>
        <input type="range" min={0} max={30} step={.1} value={t.delay??0} aria-label={'调整动画 '+(t.index+1)+' 延迟（秒）'} onChange={e=>change(t.index,{delay:e.target.valueAsNumber})}/>
      </label>)}
    </details>
    <ol>{list.map((a,index)=>{
      const effect=animationEffects[a.effect]
      const chart=items.find(item=>item.id===a.target&&item.kind==='chart')
      return <li key={a.target+index+a.effect}>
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
        <select aria-label={'第 '+(index+1)+' 个动画的效果'} value={a.effect} onChange={e=>change(index,{effect:e.target.value as Animation['effect'],direction:undefined,build:phase(e.target.value as Animation['effect'])?undefined:a.build})}>
          {Object.entries(animationEffects).filter(([key])=>compatibleEffect(list,index,key as Animation['effect'])).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
        <details className="draft-motion-options"><summary>更多设置与组合动画</summary><div>
          {chart?.kind==='chart'&&phase(a.effect)===0&&<label>图表
            <select aria-label={'第 '+(index+1)+' 个动画的图表播放方式'} value={a.build??'one'} onChange={e=>change(index,{build:e.target.value as Animation['build']})}>
              <option value="one">整图</option>
              {chart.series.length>1&&<option value="series">按系列</option>}
              <option value="category">按类别</option>
            </select></label>}
          <label>延迟（秒）<input type="number" min={0} max={30} step={.1} key={'delay'+a.delay} defaultValue={a.delay??0}
            onBlur={e=>{const v=e.target.valueAsNumber;if(Number.isFinite(v)&&v>=0&&v<=30)change(index,{delay:v});else e.target.value=String(a.delay??0)}}/></label>
          <label>重复次数<input type="number" min={1} max={20} key={'repeat'+a.repeat} defaultValue={a.repeat??1}
            onBlur={e=>{const v=e.target.valueAsNumber;if(Number.isInteger(v)&&v>=1&&v<=20)change(index,{repeat:v});else e.target.value=String(a.repeat??1)}}/></label>
          {list.findIndex(b=>b.target===a.target)===index&&list.length<32&&(['fade','pulse','fadeOut'] as const).map((effect,k)=>
            (k===1||!list.some(b=>b.target===a.target&&phase(b.effect)===k))&&<button key={effect} type="button" onClick={()=>insert(a,effect)}>＋{['入场','强调','退出'][k]}</button>)}
          <button type="button" disabled={!index||list[index-1].target===a.target&&!(phase(a.effect)===1&&phase(list[index-1].effect)===1)} aria-label="动画上移" onClick={()=>move(index,-1)}>↑</button>
          <button type="button" disabled={index===list.length-1||list[index+1].target===a.target&&!(phase(a.effect)===1&&phase(list[index+1].effect)===1)} aria-label="动画下移" onClick={()=>move(index,1)}>↓</button>
        </div></details>
        <button type="button" className="draft-remove-motion" aria-label={'移除第 '+(index+1)+' 个动画'} onClick={()=>set(list.filter((_,i)=>i!==index))}>×</button>
      </li>
    })}</ol>
  </div>
}
