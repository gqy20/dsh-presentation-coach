import {useId,useState} from 'react'
import {blocks} from './course-blocks'
import {inlineRuns} from './table-text'
import {pivotAggs,type PivotAgg} from './pivot'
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
  const field=(key:'rows'|'cols'|'value',label:string)=><label>{label}
    <input list={id} aria-label={'透视'+label} placeholder="列名或列号" defaultValue={draft[key]}
      onBlur={event=>commit({...draft,[key]:event.currentTarget.value})}
      onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}}/></label>
  const ready=!!saved?.rows&&!!saved?.value
  return <div className="draft-row draft-pivot">
    <datalist id={id}>{headers.map(header=><option key={header} value={header}/>)}</datalist>
    {field('rows','行字段')}{field('cols','列字段')}{field('value','值字段')}
    <label>聚合<select aria-label="透视聚合方式" disabled={!ready} value={saved?.agg??'sum'} onChange={event=>update({pivot:{...saved!,agg:event.target.value as PivotAgg}})}>
      {Object.entries(pivotAggs).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label><input type="checkbox" aria-label="透视显示合计" disabled={!ready} checked={saved?.totals!==false}
      onChange={event=>update({pivot:{...saved!,totals:event.target.checked}})}/>合计</label>
  </div>
}
