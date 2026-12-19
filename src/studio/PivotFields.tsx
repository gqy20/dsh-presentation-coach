import {useId,useState} from 'react'
import {blocks} from './course-blocks'
import {inlineRuns} from './table-text'
import {pivotAggs,pivotSorts,type Pivot,type PivotAgg} from './pivot'
import type {Page} from './model'

type Props={page:Page;update:(diff:Partial<Page>)=>void;fail:(text:string)=>void}

// Fields commit on blur so a half-filled spec never reaches validation.
export function PivotFields({page,update,fail}:Props){
  const id=useId()
  const headers=blocks(page.body).table[0]?.map(cell=>inlineRuns(cell).map(run=>run.text).join('').trim()).filter(Boolean)??[]
  const saved=page.pivot
  const [draft,setDraft]=useState({rows:saved?.rows??'',cols:saved?.cols??'',value:saved?.value??''})
  const commit=(next:{rows:string;cols:string;value:string})=>{
    setDraft(next)
    if(!next.rows.trim()||!next.value.trim())return
    const pivot={rows:next.rows.trim(),...(next.cols.trim()?{cols:next.cols.trim()}:{}),value:next.value.trim(),
      ...(saved?.agg?{agg:saved.agg}:{}),...(saved?.totals!==undefined?{totals:saved.totals}:{})}
    try{update({pivot})}catch(error){fail(error instanceof Error?error.message:String(error))}
  }
  const set=(change:Partial<Pivot>)=>{
    try{update({pivot:{...saved!,...change}})}catch(error){fail(error instanceof Error?error.message:String(error))}
  }
  const field=(key:'rows'|'cols'|'value',label:string)=><label>{label}
    <input list={id} aria-label={'透视'+label} placeholder="列名或列号" defaultValue={draft[key]}
      onBlur={event=>commit({...draft,[key]:event.currentTarget.value})}
      onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}}/></label>
  const ready=!!saved?.rows&&!!saved?.value
  const additive=(saved?.agg??'sum')!=='avg'&&(saved?.agg??'sum')!=='min'&&(saved?.agg??'sum')!=='max'
  return <div className="draft-row draft-pivot">
    <datalist id={id}>{headers.map(header=><option key={header} value={header}/>)}</datalist>
    {field('rows','行字段')}{field('cols','列字段')}{field('value','值字段')}
    <label>聚合<select aria-label="透视聚合方式" disabled={!ready} value={saved?.agg??'sum'} onChange={event=>set({agg:event.target.value as PivotAgg,percent:undefined})}>
      {Object.entries(pivotAggs).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label>排序<select aria-label="透视排序" disabled={!ready} value={saved?.sort??'first'} onChange={event=>set({sort:event.target.value==='first'?undefined:event.target.value as Pivot['sort']})}>
      {Object.entries(pivotSorts).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label>前 N 行<input aria-label="透视保留行数" inputMode="numeric" disabled={!ready} key={'limit'+(saved?.limit??'')} defaultValue={saved?.limit??''} placeholder="不限"
      onBlur={event=>{const raw=event.currentTarget.value.trim();if(raw===(saved?.limit??'').toString())return
        set({limit:raw?Number(raw):undefined})}}
      onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}}/></label>
    <label><input type="checkbox" aria-label="透视显示合计" disabled={!ready} checked={saved?.totals!==false}
      onChange={event=>set({totals:event.target.checked})}/>合计</label>
    <label><input type="checkbox" aria-label="透视占比列" disabled={!ready||!additive} checked={!!saved?.percent}
      onChange={event=>set({percent:event.target.checked||undefined})}/>占比</label>
    <label>小数位<select aria-label="透视小数位" disabled={!ready} value={saved?.decimals??''} onChange={event=>set({decimals:event.target.value===''?undefined:+event.target.value as 0|1|2})}>
      <option value="">自动</option><option value="0">0</option><option value="1">1</option><option value="2">2</option></select></label>
  </div>
}
