import {storyTypes,supportsStory} from './chart-story'
import {storyMotion} from './story-motion'
import type {Element} from './geometry'
import {intents,highlights,checkChart,labelPosition,chartTypes,chartSorts,chartLabelPos,chartFormats,type ChartOptions,type ChartType} from './chart-options'
import type {Page} from './model'

type Props={system?:boolean;items?:Element[];page:Page;update:(diff:Partial<Page>)=>void;fail:(text:string)=>void}

export function ChartFields({system,items=[],page,update,fail}:Props){
  const saved=page.chart??{}
  const set=(change:Partial<ChartOptions>)=>{
    try{
      const chart=checkChart({...saved,...change})
      const reset=change.type&&(storyTypes.includes(change.type)||change.type==='auto')&&
        page.animations?.some(a=>a.target.startsWith('chart-')&&(a.build==='series'||a.build==='category'))
      update({chart,...(reset&&{animations:page.animations?.map(a=>a.target.startsWith('chart-')&&a.build?{...a,build:'one' as const}:a)})})
    }catch(error){fail(error instanceof Error?error.message:String(error))}
  }
  const type=saved.type??(system||saved.intent||saved.highlight!==undefined||saved.interval||saved.reference!==undefined||saved.unit?'auto':'bar')
  const chart=items.find(item=>item.kind==='chart')
  const advanced=supportsStory(type)
  const story=!!chart?.story||advanced&&!['line','column'].includes(type)
  const isPie=type==='pie'||type==='donut',isLine=type==='line'
  const positions=isPie||isLine||story?{outEnd:'显示',none:'隐藏'}:type==='stacked'?{ctr:'居中',inEnd:'条内',none:'隐藏'}:chartLabelPos
  return <div className="draft-row draft-pivot">
    <label>类型<select aria-label="图表类型" value={type} onChange={event=>{
      const type=event.target.value as ChartType
      set({type,intent:undefined,...(!supportsStory(type)&&{highlight:undefined,reference:undefined,interval:undefined,unit:undefined}),
        ...(['scatter','slope','bubble'].includes(type)&&{interval:undefined}),...(['difference','confidence','combo','waterfall'].includes(type)&&{sort:undefined})})
    }}>
      {Object.entries(chartTypes).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    {type==='auto'&&<label>意图<select aria-label="图表意图" value={saved.intent??''} onChange={e=>set({intent:e.target.value as ChartOptions['intent']||undefined})}>
      <option value="">自动{chart?.chartType?' · '+chartTypes[chart.chartType]:''}</option>
      {Object.entries(intents).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
    {advanced&&<>
      <label>高亮<select aria-label="图表高亮" value={saved.highlight??''} onChange={e=>set({highlight:Number(e.target.value)||e.target.value as ChartOptions['highlight']||undefined})}>
        <option value="">自动</option>{Object.entries(highlights).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        {chart?.labels.map((v,i)=><option key={i} value={i+1}>{i+1} · {v}</option>)}</select></label>
      <label>单位<input size={7} aria-label="图表单位" maxLength={12} defaultValue={saved.unit} onBlur={e=>{if(e.target.value!==(saved.unit??''))set({unit:e.target.value||undefined})}}/></label>
      <label>参考线<input size={7} aria-label="图表参考线" inputMode="decimal" defaultValue={saved.reference} onBlur={e=>{
        const raw=e.target.value.trim()
        if(raw!==String(saved.reference??''))set({reference:raw?Number(raw):undefined})
      }}/></label>
      {!['bubble','scatter','slope'].includes(chart?.chartType??type)&&<label>区间<input size={7} aria-label="图表区间" placeholder="行号 2–4" defaultValue={saved.interval?.join('–')} onBlur={e=>{
        const raw=e.target.value.trim()
        if(raw!==(saved.interval?.join('–')??''))set({interval:raw?raw.split(/[-–,，]/).map(Number) as [number,number]:undefined})
      }}/></label>}
      {chart?.story&&!page.animations?.length&&<button type="button" onClick={()=>update({animations:storyMotion(page,items).animations})}>编排图表动画</button>}
    </>}
    <label>排序<select disabled={['waterfall','difference','combo','confidence'].includes(chart?.chartType??type)&&!saved.sort} aria-label="图表排序" value={saved.sort??'none'} onChange={event=>set({sort:event.target.value==='none'?undefined:event.target.value as ChartOptions['sort']})}>
      {Object.entries(chartSorts).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label>标签<select aria-label="图表标签位置" value={labelPosition(type,saved.labelPos)} onChange={event=>set({labelPos:event.target.value as ChartOptions['labelPos']})}>
      {Object.entries(positions).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    {!isPie&&<label>格式<select aria-label="图表数值格式" value={saved.format??'general'} onChange={event=>set({format:event.target.value==='general'?undefined:event.target.value as ChartOptions['format']})}>
      {Object.entries(chartFormats).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}
    <label>小数位<select aria-label="图表小数位" value={saved.digits??''} onChange={e=>set({digits:e.target.value===''?undefined:Number(e.target.value)})}>
      <option value="">自动</option>{Array.from({length:11},(_,i)=><option value={i} key={i}>{i}</option>)}</select></label>
    {!isPie&&!isLine&&(!story||['column','combo','waterfall'].includes(chart?.chartType??type))&&<label>间距<input aria-label="图表条间距" inputMode="numeric" key={'gap'+(saved.gap??'')} defaultValue={saved.gap??''} placeholder="60"
      onBlur={event=>{const raw=event.currentTarget.value.trim();if(raw===(saved.gap??'').toString())return;set({gap:raw?Number(raw):undefined})}}
      onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}}/></label>}
    {!isPie&&<label><input type="checkbox" aria-label="图表网格线" checked={saved.grid??story} onChange={event=>set({grid:event.target.checked})}/>网格</label>}
  </div>
}
