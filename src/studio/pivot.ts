import {CoachError} from '../issues'
import {inlineRuns} from './table-text'

export const pivotAggs={sum:'合计',count:'计数',avg:'平均',min:'最小',max:'最大'} as const
export type PivotAgg=keyof typeof pivotAggs
export const pivotSorts={first:'首次出现',key:'按名称',value:'按合计'} as const
export type PivotSort=keyof typeof pivotSorts
// rows/cols/value name a header cell or a 1-based column number.
export type Pivot={rows:string;cols?:string;value:string;agg?:PivotAgg;totals?:boolean;
  sort?:PivotSort;limit?:number;percent?:boolean;decimals?:0|1|2}

export function checkPivot(input:unknown):Pivot{
  if(!input||typeof input!=='object'||Array.isArray(input))throw new CoachError('INVALID_PIVOT','透视参数须为对象',{field:'pivot'})
  const p=input as Record<string,unknown>
  if(Object.keys(p).some(k=>!['rows','cols','value','agg','totals','sort','limit','percent','decimals'].includes(k)))
    throw new CoachError('INVALID_PIVOT','透视参数只接受 rows、cols、value、agg、totals、sort、limit、percent、decimals',{field:'pivot'})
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
  if(p.sort!==undefined&&(typeof p.sort!=='string'||!Object.hasOwn(pivotSorts,p.sort)))throw new CoachError('INVALID_PIVOT','排序可选 '+Object.keys(pivotSorts).join('、'),{field:'pivot'})
  if(p.limit!==undefined&&(typeof p.limit!=='number'||!Number.isInteger(p.limit)||p.limit<1||p.limit>20))throw new CoachError('INVALID_PIVOT','limit 须为 1 至 20 的整数',{field:'pivot'})
  if(p.percent!==undefined&&typeof p.percent!=='boolean')throw new CoachError('INVALID_PIVOT','percent 须为布尔值',{field:'pivot'})
  if(p.decimals!==undefined&&![0,1,2].includes(p.decimals as number))throw new CoachError('INVALID_PIVOT','decimals 可选 0、1、2',{field:'pivot'})
  if(p.percent&&(p.agg??'sum')!=='sum'&&(p.agg??'sum')!=='count')throw new CoachError('INVALID_PIVOT','占比只用于 sum 或 count，平均、最小、最大不可相加',{field:'pivot'})
  return {rows,...(cols!==undefined?{cols}:{}),value,...(p.agg!==undefined?{agg:p.agg as PivotAgg}:{}),...(p.totals!==undefined?{totals:p.totals}:{}),
    ...(p.sort!==undefined?{sort:p.sort as PivotSort}:{}),...(p.limit!==undefined?{limit:p.limit}:{}),...(p.percent!==undefined?{percent:p.percent}:{}),
    ...(p.decimals!==undefined?{decimals:p.decimals as 0|1|2}:{})}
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
  const flat=(keys:string[])=>keys.flatMap(key=>[...buckets.get(key)!.values()].flat())
  // Order keys by first appearance, label or total; Top-N folds the rest into 其他.
  const totals=spec.totals!==false,blank=numeric&&agg!=='sum'?'—':'0'
  const byLabel=(a:string,b:string)=>a.localeCompare(b,'zh-Hans-CN',{numeric:true})
  if(spec.sort==='key'){rowKeys.sort(byLabel);colKeys.sort(byLabel)}
  else if(spec.sort==='value'){
    const columnTotal=(ck:string)=>reduce(rowKeys.flatMap(rk=>buckets.get(rk)!.get(ck)??[]))
    rowKeys.sort((a,b)=>reduce(flat([b]))-reduce(flat([a]))||byLabel(a,b))
    colKeys.sort((a,b)=>columnTotal(b)-columnTotal(a)||byLabel(a,b))
  }
  if(spec.limit!==undefined&&rowKeys.length>spec.limit){
    const kept=rowKeys.slice(0,spec.limit),rest=rowKeys.slice(spec.limit)
    const folded=new Map<string,number[]>()
    for(const rk of rest)for(const [ck,samples] of buckets.get(rk)!)folded.set(ck,[...(folded.get(ck)??[]),...samples])
    for(const [ck,samples] of buckets.get('其他')??[])folded.set(ck,[...(folded.get(ck)??[]),...samples])
    buckets.set('其他',folded)
    rowKeys.length=0;rowKeys.push(...kept,'其他')
  }
  const grand=reduce(flat(rowKeys))
  const fmt=(n:number)=>{
    const fixed=spec.decimals!==undefined?n.toFixed(spec.decimals):Number.isInteger(n)?String(n):String(+n.toFixed(2))
    const negative=fixed.startsWith('-'),[whole,fraction]=fixed.replace('-','').split('.')
    return (negative?'-':'')+whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction?'.'+fraction:'')
  }
  const share=(n:number)=>grand?(+(n/grand*100).toFixed(1))+'%':'—'
  const corner=agg==='sum'?names[r]:names[r]+'（'+label+'）'
  const percent=!!spec.percent
  const header=c<0
    ?[names[r],names[v]+'（'+label+'）',...(percent?['占比']:[])]
    :[corner,...colKeys,...(totals?[label]:[]),...(percent?['占比']:[])]
  const matrix=[header]
  for(const rk of rowKeys){
    const sum=reduce(flat([rk]))
    matrix.push(c<0?[rk,fmt(sum),...(percent?[share(sum)]:[])]:
      [rk,...colKeys.map(ck=>{const hit=buckets.get(rk)!.get(ck);return hit?fmt(reduce(hit)):blank}),...(totals?[fmt(sum)]:[]),...(percent?[share(sum)]:[])])
  }
  if(totals)matrix.push(c<0?[label,fmt(grand),...(percent?[share(grand)]:[])]:
    [label,...colKeys.map(ck=>fmt(reduce(rowKeys.flatMap(rk=>buckets.get(rk)!.get(ck)??[])))),fmt(grand),...(percent?[share(grand)]:[])])
  return matrix
}
