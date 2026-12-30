import {CoachError} from '../issues'

export const chartTypes={bar:'条形图',column:'柱状图',line:'折线图',pie:'饼图',donut:'环形图',stacked:'堆积条形',auto:'按数据与标题选择',combo:'柱线组合',difference:'差值带',dumbbell:'哑铃图',slope:'坡度图',scatter:'散点图',bubble:'气泡图',error:'误差线',confidence:'置信区间',waterfall:'瀑布图'} as const
export type ChartType=keyof typeof chartTypes
export const chartSorts={none:'原序',desc:'降序',asc:'升序'} as const
export type ChartSort=keyof typeof chartSorts
export const chartLabelPos={outEnd:'条尾',inEnd:'条内',ctr:'居中',none:'隐藏'} as const
export type ChartLabelPos=keyof typeof chartLabelPos
export const chartFormats={general:'原始',comma:'千分位',percent:'百分比',scientific:'科学计数'} as const
export type ChartFormat=keyof typeof chartFormats
export const intents={trend:'时间趋势',gap:'两组差距',paired:'前后对比',rank:'排名变化',relation:'变量关系',contribution:'增减贡献',uncertainty:'不确定性',compare:'数值比较',combo:'柱线对照'} as const
export const highlights={peak:'最大值',gap:'最大差距',change:'最大相邻变化',last:'最后一项',none:'无'} as const
export type StoryOptions={intent?:keyof typeof intents;highlight?:keyof typeof highlights|number;interval?:[number,number];reference?:number;unit?:string}
export type ChartOptions=StoryOptions&{type?:ChartType;sort?:ChartSort;colors?:string[];labelPos?:ChartLabelPos;format?:ChartFormat;digits?:number;gap?:number;grid?:boolean}

export function checkChart(input:unknown):ChartOptions{
  if(!input||typeof input!=='object'||Array.isArray(input))throw new CoachError('INVALID_CHART','图表参数须为对象',{field:'chart'})
  const c=input as Record<string,unknown>
  if(Object.keys(c).some(k=>!['type','sort','colors','labelPos','format','digits','gap','grid','intent','highlight','reference','interval','unit'].includes(k)))
    throw new CoachError('INVALID_CHART','图表含未知参数，见 help chart',{field:'chart'})
  if(c.type!==undefined&&(typeof c.type!=='string'||!Object.hasOwn(chartTypes,c.type)))throw new CoachError('INVALID_CHART','图表类型可选 '+Object.keys(chartTypes).join('、'),{field:'chart'})
  if(c.sort!==undefined&&(typeof c.sort!=='string'||!Object.hasOwn(chartSorts,c.sort)))throw new CoachError('INVALID_CHART','排序可选 '+Object.keys(chartSorts).join('、'),{field:'chart'})
  if(c.colors!==undefined&&(!Array.isArray(c.colors)||c.colors.length>8||c.colors.some(v=>typeof v!=='string'||!/^[a-f\d]{6}$/i.test(v))))throw new CoachError('INVALID_CHART','colors 须为最多 8 个六位十六进制颜色',{field:'chart'})
  if(c.labelPos!==undefined&&(typeof c.labelPos!=='string'||!Object.hasOwn(chartLabelPos,c.labelPos)))throw new CoachError('INVALID_CHART','标签位置可选 '+Object.keys(chartLabelPos).join('、'),{field:'chart'})
  if(c.format!==undefined&&(typeof c.format!=='string'||!Object.hasOwn(chartFormats,c.format)))throw new CoachError('INVALID_CHART','数值格式可选 '+Object.keys(chartFormats).join('、'),{field:'chart'})
  if(c.digits!==undefined&&(typeof c.digits!=='number'||!Number.isInteger(c.digits)||c.digits<0||c.digits>10))throw new CoachError('INVALID_CHART','小数位须为 0–10 的整数',{field:'chart'})
  if(c.gap!==undefined&&(typeof c.gap!=='number'||!Number.isInteger(c.gap)||c.gap<0||c.gap>200))throw new CoachError('INVALID_CHART','gap 须为 0–200 的整数',{field:'chart'})
  if(c.grid!==undefined&&typeof c.grid!=='boolean')throw new CoachError('INVALID_CHART','grid 须为布尔值',{field:'chart'})
  const index=(v:unknown)=>typeof v==='number'&&Number.isInteger(v)&&v>=1&&v<=20
  const invalid=(message:string)=>{throw new CoachError('INVALID_CHART',message,{field:'chart'})}
  if(c.intent!==undefined&&(typeof c.intent!=='string'||!Object.hasOwn(intents,c.intent)))invalid('未知图表意图')
  if(c.highlight!==undefined&&!index(c.highlight)&&(typeof c.highlight!=='string'||!Object.hasOwn(highlights,c.highlight)))invalid('高亮用 peak、gap、change、last、none 或从 1 开始的行号')
  if(c.reference!==undefined&&(typeof c.reference!=='number'||!Number.isFinite(c.reference)||Math.abs(c.reference)>1e100))invalid('参考值须为有限数值')
  if(c.interval!==undefined&&(!Array.isArray(c.interval)||c.interval.length!==2||!c.interval.every(index)||c.interval[0]>=c.interval[1]))invalid('区间须为递增的两个行号')
  if(c.unit!==undefined&&(typeof c.unit!=='string'||c.unit.length>12||/[\x00-\x1f]/.test(c.unit)))invalid('单位最多 12 字')
  const extra=Object.fromEntries(['intent','highlight','reference','interval','unit'].filter(k=>c[k]!==undefined).map(k=>[k,c[k]]))
  return {...extra,...(c.digits!==undefined?{digits:c.digits as number}:{}),...(c.type!==undefined?{type:c.type as ChartType}:{}),...(c.sort!==undefined?{sort:c.sort as ChartSort}:{}),
    ...(c.colors!==undefined?{colors:c.colors as string[]}:{}),...(c.labelPos!==undefined?{labelPos:c.labelPos as ChartLabelPos}:{}),
    ...(c.format!==undefined?{format:c.format as ChartFormat}:{}),...(c.gap!==undefined?{gap:c.gap}:{}),...(c.grid!==undefined?{grid:c.grid}:{})}
}

export const defaultPalette=['204A77','3B7DD8','7FB3E0','A8D4F0','5BA08E','8CC5B2','C4A35A','E0C88A']

function decimalPlaces(value:number){
  const [m,e]=String(value).split('e')
  return Math.max(0,(m.split('.')[1]?.length??0)-Number(e??0))
}

export function precision(values:number[],format?:ChartFormat,digits?:number){
  const percent=format==='percent'
  const scaled=values.map(v=>percent?v*100:v)
  let places=digits??(percent?1:Math.min(6,Math.max(0,...scaled.map(decimalPlaces))))
  const distinct=new Set(scaled)
  const lost=()=>scaled.some(v=>v!==0&&Number(v.toFixed(places))===0)||new Set(scaled.map(v=>v.toFixed(places))).size<distinct.size
  while(digits===undefined&&places<10&&lost())places++
  const scientific=format==='scientific'||(digits===undefined&&!percent&&(lost()||places>7||scaled.some(v=>Math.abs(v)>=1e10)))
  if(scientific){
    places=digits??3
    while(digits===undefined&&places<12&&new Set(values.map(v=>v.toExponential(places))).size<distinct.size)places++
  }
  const fixed=digits!==undefined||percent||scientific
  const code=(format==='comma'&&!scientific?'#,##0':'0')+(places?'.'+(fixed?'0':'#').repeat(places):'')+(scientific?'E+00':percent?'%':'')
  return {code,places,scientific,fixed}
}

export function formatValue(value:number,format?:ChartFormat,digits?:number,plan=precision([value],format,digits)):string{
  if(plan.scientific){
    const [m,e]=value.toExponential(plan.places).split('e')
    return m+'E'+e[0]+e.slice(1).padStart(2,'0')
  }
  const v=format==='percent'?value*100:value
  const raw=v.toFixed(plan.places)
  const [whole,frac]=(plan.fixed?raw:String(Number(raw))).split('.')
  return (format==='comma'?whole.replace(/\B(?=(\d{3})+(?!\d))/g,','):whole)+(frac?'.'+frac:'')+(format==='percent'?'%':'')
}

export function sortSeries(labels:string[],series:{name:string;values:number[];color:string}[],sort?:ChartSort){
  if(!sort||sort==='none')return {labels,series}
  const totals=labels.map((_,i)=>series.reduce((sum,s)=>sum+s.values[i],0))
  const order=labels.map((_,i)=>i).sort((a,b)=>sort==='desc'?totals[b]-totals[a]:totals[a]-totals[b])
  return {labels:order.map(i=>labels[i]),series:series.map(s=>({...s,values:order.map(i=>s.values[i])}))}
}

type ChartNode=Extract<import('./geometry').Element,{kind:'chart'}>

export function labelPosition(type:ChartType,pos:ChartLabelPos='outEnd'){
  if(pos==='none')return pos
  if(type==='stacked')return pos==='inEnd'?'inEnd':'ctr'
  if(type==='line'||type==='pie'||type==='donut')return 'outEnd'
  return pos
}

// Pick the higher contrast of black and white using relative sRGB luminance.
export function labelInk(fill:string){
  const linear=(i:number)=>{
    const c=parseInt(fill.slice(i,i+2),16)/255
    return c<=.04045?c/12.92:((c+.055)/1.055)**2.4
  }
  return .2126*linear(0)+.7152*linear(2)+.0722*linear(4)>.179?'000000':'FFFFFF'
}

export function chartStyle(node:ChartNode){
  const type=node.chartType??'bar',pie=type==='pie'||type==='donut'
  const pos=labelPosition(type,node.labelPos)
  const palette=node.colors?.length?node.colors:defaultPalette
  const colors=pie?node.labels.map((_,i)=>palette[i%palette.length]):node.series.map(s=>s.color)
  const inside=type==='donut'||pos==='ctr'||pos==='inEnd'
  const peak=type==='stacked'?Math.max(...node.labels.map((_,i)=>node.series.reduce((sum,s)=>sum+s.values[i],0))):Math.max(...node.series.flatMap(s=>s.values))
  const unit=10**Math.max(-307,Math.floor(Math.log10((Math.abs(peak)||1)/5)))
  const step=([1,2,2.5,5,10].find(n=>n*unit*5>=peak)??10)*unit
  // Leave room for extrema labels above columns and to the right of bars.
  const headroom=pos==='outEnd'?1.12:1
  const max=Math.ceil((peak||1)/step*headroom)*step
  const values=node.series.flatMap(s=>s.values)
  const total=values.reduce((a,b)=>a+b,0)
  const fmt=pie?'percent':node.format
  const plan=precision(pie?values.map(v=>v/(total||1)):values,fmt,node.digits)
  const display=(v:number)=>formatValue(v,fmt,node.digits,plan)
  // A coarse data-label setting must not turn multiple axis ticks into zero.
  const autoAxis=precision([0,step],fmt)
  const axis=node.digits===undefined||node.digits<autoAxis.places||autoAxis.scientific&&fmt!=='scientific'
    ?autoAxis:precision([0,step],fmt,node.digits)
  const tick=(v:number)=>formatValue(v,fmt,node.digits,axis)
  return {pos,colors,inside,display,tick,axisFormat:axis.code,format:plan.code,step,max,gap:node.gap??60,show:pos!=='none'}
}
