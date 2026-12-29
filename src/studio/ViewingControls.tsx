import {useEffect,useRef,useState} from 'react'
import type {Sheet} from './layout'
import {paintPage} from './pdf-export'
import {viewingModes,viewingScale,widths,type viewingReview,type Viewing} from './viewing'

type Props={view:Viewing;change:(value:Viewing)=>void}
export function ViewMode({view,change}:Props){
  return <label>观看环境<select aria-label="观看环境" value={view.mode} onChange={e=>change({...view,mode:e.target.value as Viewing['mode']})}>
    {Object.entries(viewingModes).map(([key,name])=><option key={key} value={key}>{name}</option>)}
  </select></label>
}
function Dimension({title,unit,value,min,max,step,change}:{title:string;unit:string;value:number;min:number;max:number;step:number;change:(n:number)=>void}){
  return <label>{title}<input type="number" aria-label={`${title==='幕布'?'幕布对角线':'后排距离'}（${unit}）`} title={`${min}–${max} ${unit}`}
    min={min} max={max} step={step} required defaultValue={value}
    onBlur={e=>{const el=e.currentTarget;if(el.validity.valid)change(el.valueAsNumber);else el.value=String(value)}}
    onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(e.currentTarget.reportValidity())e.currentTarget.blur()}}}/>{unit}</label>
}
export function ViewOptions({view,change}:Props){
  if(view.mode==='original')return null
  const {scale}=viewingScale(view)
  return <div className="view-options">
    <Dimension key={'screen'+view.inches} title="幕布" unit="英寸" value={view.inches} min={20} max={600} step={1} change={inches=>change({...view,inches})}/>
    <Dimension key={'seat'+view.meters} title="后排" unit="米" value={view.meters} min={.5} max={100} step={.1} change={meters=>change({...view,meters})}/>
    <label>分辨率<select aria-label="投影分辨率" value={view.width} onChange={e=>change({...view,width:Number(e.target.value)})}>
      {widths.map(w=><option key={w} value={w}>{w} × {w*9/16}</option>)}
    </select></label>
    <span>{view.mode==='far'?`相对 120 英寸、4 米显示 ${Math.round(scale*1000)/10}%（上限 100%）`:'16∶9 模拟'} · 需现场复核</span>
  </div>
}

const filters={room:'contrast(.82) saturate(.92) blur(.35px)',far:'contrast(.82)',bright:'contrast(.5) brightness(1.15) saturate(.76) blur(.5px)',gray:'grayscale(1)',original:'none'}
export function Projection({view,sheet,large}:{view:Viewing;sheet:Sheet;large:boolean}){
  const ref=useRef<HTMLCanvasElement>(null),[failed,fail]=useState(false)
  // Keep only viewport thumbnails alive and use the selected full raster in zoom.
  const width=large?view.width:Math.min(640,view.width)
  useEffect(()=>{
    const canvas=ref.current!
    let stale=false
    fail(false)
    const draw=async()=>{
      const source=document.createElement('canvas')
      source.width=view.width;source.height=view.width*9/16
      const ctx=source.getContext('2d')!
      ctx.scale(view.width/1280,view.width/1280)
      await paintPage(ctx,sheet)
      if(!stale)canvas.getContext('2d')!.drawImage(source,0,0,width,width*9/16)
      source.width=0
    }
    const frame=requestAnimationFrame(()=>void draw().catch(()=>{if(!stale)fail(true)}))
    return ()=>{stale=true;cancelAnimationFrame(frame)}
  },[sheet,view.width,width])
  return <span className="projection-frame" aria-hidden={failed?undefined:true}>
    <canvas ref={ref} width={width} height={width*9/16} hidden={failed} style={{width:`${viewingScale(view).scale*100}%`,filter:filters[view.mode]}}/>
    {failed&&<span role="alert">模拟失败，请切回原始画面核对素材</span>}
  </span>
}

export function ViewRisks({report,large=false}:{report?:ReturnType<typeof viewingReview>;large?:boolean}){
  if(!report)return null
  const {smallText,examples,lines,thinnest}=report
  const summary=[smallText&&`小字 ${smallText} 处`,lines&&`细线 ${lines} 处`].filter(Boolean).join(' · ')
  if(!large)return summary?<span className="view-risk">{summary}</span>:null
  return <div className="view-report" aria-live="polite">
    <span>{summary||'未检出小字或细线'} · 截图文字需目检</span>
    {examples.map((item,i)=><span key={i}>「{item.sample}」<span className="view-unit">{item.size} px</span> 字框约 <span className="view-unit">{item.mm} mm，</span>视角 <span className="view-unit">{item.arcmin} 角分，</span>投影约 <span className="view-unit">{item.pixels} px</span></span>)}
    {thinnest&&<span>最细线宽 <span className="view-unit">{thinnest.width} px，</span>视角 <span className="view-unit">{thinnest.arcmin} 角分，</span>投影约 <span className="view-unit">{thinnest.pixels} px</span></span>}
    <span>参考阈值为字框低于 20 角分或 16 投影像素，线宽低于 1 角分或 1.5 投影像素。</span>
  </div>
}
