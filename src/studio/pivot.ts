import {CoachError} from '../issues'
import {inlineRuns} from './table-text'

export const pivotAggs={sum:'合计',count:'计数',avg:'平均',min:'最小',max:'最大'} as const
export type PivotAgg=keyof typeof pivotAggs
// rows/cols/value name a header cell or a 1-based column number.
export type Pivot={rows:string;cols?:string;value:string;agg?:PivotAgg;totals?:boolean}

export function checkPivot(input:unknown):Pivot{
  if(!input||typeof input!=='object'||Array.isArray(input))throw new CoachError('INVALID_PIVOT','透视参数须为对象',{field:'pivot'})
  const p=input as Record<string,unknown>
  if(Object.keys(p).some(k=>!['rows','cols','value','agg','totals'].includes(k)))throw new CoachError('INVALID_PIVOT','透视参数只接受 rows、cols、value、agg、totals',{field:'pivot'})
  const name=(key:'rows'|'cols'|'value')=>{
    const v=p[key]
    if(typeof v!=='string'||!v.trim()||v.length>60||/[\r\n|]/.test(v))throw new CoachError('INVALID_PIVOT','透视字段请填列名或从 1 起的列号：'+key,{field:'pivot'})
    return v.trim()
  }
  const rows=name('rows'),value=name('value')
  if(rows===value)throw new CoachError('INVALID_PIVOT','rows 与 value 不能是同一列',{field:'pivot'})
  const cols=p.cols===undefined?undefined:name('cols')
  if(cols!==undefined&&(cols===rows||cols===value))throw new CoachError('INVALID_PIVOT','cols 须与 rows、value 不同',{field:'pivot'})
  if(p.agg!==undefined&&(typeof p.agg!=='string'||!Object.hasOwn(pivotAggs,p.agg)))throw new CoachError('INVALID_PIVOT','聚合方式可选 '+Object.keys(pivotAggs).join('、'),{field:'pivot'})
  if(p.totals!==undefined&&typeof p.totals!=='boolean')throw new CoachError('INVALID_PIVOT','totals 须为布尔值',{field:'pivot'})
  return {rows,...(cols!==undefined?{cols}:{}),value,...(p.agg!==undefined?{agg:p.agg as PivotAgg}:{}),...(p.totals!==undefined?{totals:p.totals}:{})}
}

// Raw records become a cross-tab: first row is the header, keys keep first-seen order.
export function pivotRows(table:string[][],spec:Pivot):string[][]{
  const [head,...body]=table
  if(!head||head.length<2)throw Error('数据透视表至少需要两列：行字段和值字段')
  if(!body.length)throw Error('数据透视表需要至少一行数据')
  if(body.some(row=>row.length!==head.length))throw Error('原始数据每行列数须与表头一致')
  const plain=(s:unknown)=>inlineRuns(String(s??'')).map(run=>run.text).join('').trim()
  const names=head.map(plain)
  const col=(key:string)=>{
    const i=names.indexOf(key)
    return i>=0?i:/^\d+$/.test(key)&&+key>=1&&+key<=names.length?+key-1:-1
  }
  const r=col(spec.rows),c=spec.cols===undefined?-1:col(spec.cols),v=col(spec.value)
  if(r<0)throw Error('找不到行字段「'+spec.rows+'」，表头：'+names.join('、'))
  if(spec.cols!==undefined&&c<0)throw Error('找不到列字段「'+spec.cols+'」，表头：'+names.join('、'))
  if(v<0)throw Error('找不到值字段「'+spec.value+'」，表头：'+names.join('、'))
  if(r===v||c===r||c===v)throw Error('rows、cols、value 须指向不同的列')
  const agg=spec.agg??'sum',label=pivotAggs[agg],numeric=agg!=='count'
  const rowKeys:string[]=[],colKeys:string[]=[],seenCols=new Set<string>(),buckets=new Map<string,Map<string,number[]>>()
  body.forEach((row,index)=>{
    const raw=plain(row[v]),sample=numeric?Number(raw):1
    if(numeric&&(raw===''||!Number.isFinite(sample)))throw Error('第 '+(index+2)+' 行「'+names[v]+'」不是数值：'+(raw||'空')+'；统计文本请用 agg:count')
    const rk=plain(row[r]),ck=c<0?'':plain(row[c])
    if(!buckets.has(rk)){buckets.set(rk,new Map());rowKeys.push(rk)}
    const bucket=buckets.get(rk)!
    if(!seenCols.has(ck)){seenCols.add(ck);colKeys.push(ck)}
    if(!bucket.has(ck))bucket.set(ck,[])
    bucket.get(ck)!.push(sample)
  })
  const reduce=(samples:number[])=>agg==='sum'?samples.reduce((a,b)=>a+b,0):agg==='count'?samples.length:
    agg==='avg'?samples.reduce((a,b)=>a+b,0)/samples.length:agg==='min'?Math.min(...samples):Math.max(...samples)
  const fmt=(n:number)=>Number.isInteger(n)?String(n):String(+n.toFixed(2))
  const flat=(keys:string[])=>keys.flatMap(key=>[...buckets.get(key)!.values()].flat())
  const totals=spec.totals!==false,blank=numeric&&agg!=='sum'?'—':'0'
  const corner=agg==='sum'?names[r]:names[r]+'（'+label+'）'
  const matrix=[c<0?[names[r],names[v]+'（'+label+'）']:[corner,...colKeys,...(totals?[label]:[])]]
  for(const rk of rowKeys)matrix.push(c<0?[rk,fmt(reduce(flat([rk])))]:
    [rk,...colKeys.map(ck=>{const hit=buckets.get(rk)!.get(ck);return hit?fmt(reduce(hit)):blank}),...(totals?[fmt(reduce(flat([rk])))]:[])])
  if(totals)matrix.push(c<0?[label,fmt(reduce(flat(rowKeys)))]:
    [label,...colKeys.map(ck=>fmt(reduce(rowKeys.flatMap(rk=>buckets.get(rk)!.get(ck)??[])))),fmt(reduce(flat(rowKeys)))])
  return matrix
}
