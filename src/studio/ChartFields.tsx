import {labelPosition,chartTypes,chartSorts,chartLabelPos,chartFormats,type ChartOptions,type ChartType} from './chart-options'
import type {Page} from './model'

type Props={page:Page;update:(diff:Partial<Page>)=>void;fail:(text:string)=>void}

export function ChartFields({page,update,fail}:Props){
  const saved=page.chart??{}
  const set=(change:Partial<ChartOptions>)=>{
    try{update({chart:{...saved,...change}})}catch(error){fail(error instanceof Error?error.message:String(error))}
  }
  const type=saved.type??'bar'
  const isPie=type==='pie'||type==='donut',isLine=type==='line'
  const positions=isPie||isLine?{outEnd:'显示',none:'隐藏'}:type==='stacked'?{ctr:'居中',inEnd:'条内',none:'隐藏'}:chartLabelPos
  return <div className="draft-row draft-pivot">
    <label>类型<select aria-label="图表类型" value={type} onChange={event=>set({type:event.target.value as ChartType})}>
      {Object.entries(chartTypes).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label>排序<select aria-label="图表排序" value={saved.sort??'none'} onChange={event=>set({sort:event.target.value==='none'?undefined:event.target.value as ChartOptions['sort']})}>
      {Object.entries(chartSorts).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label>标签<select aria-label="图表标签位置" value={labelPosition(type,saved.labelPos)} onChange={event=>set({labelPos:event.target.value as ChartOptions['labelPos']})}>
      {Object.entries(positions).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    {!isPie&&<label>格式<select aria-label="图表数值格式" value={saved.format??'general'} onChange={event=>set({format:event.target.value==='general'?undefined:event.target.value as ChartOptions['format']})}>
      {Object.entries(chartFormats).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}
    <label>小数位<select aria-label="图表小数位" value={saved.digits??''} onChange={e=>set({digits:e.target.value===''?undefined:Number(e.target.value)})}>
      <option value="">自动</option>{Array.from({length:11},(_,i)=><option value={i} key={i}>{i}</option>)}</select></label>
    {!isPie&&!isLine&&<label>间距<input aria-label="图表条间距" inputMode="numeric" key={'gap'+(saved.gap??'')} defaultValue={saved.gap??''} placeholder="60"
      onBlur={event=>{const raw=event.currentTarget.value.trim();if(raw===(saved.gap??'').toString())return;set({gap:raw?Number(raw):undefined})}}
      onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}}/></label>}
    {!isPie&&<label><input type="checkbox" aria-label="图表网格线" checked={!!saved.grid} onChange={event=>set({grid:event.target.checked||undefined})}/>网格</label>}
  </div>
}
