import {CoachError} from '../issues'

export const chartTypes={bar:'条形图',column:'柱状图',line:'折线图',pie:'饼图',donut:'环形图',stacked:'堆积条形'} as const
export type ChartType=keyof typeof chartTypes
export const chartSorts={none:'原序',desc:'降序',asc:'升序'} as const
export type ChartSort=keyof typeof chartSorts
export const chartLabelPos={outEnd:'条尾',inEnd:'条内',ctr:'居中',none:'隐藏'} as const
export type ChartLabelPos=keyof typeof chartLabelPos
export const chartFormats={general:'原始',comma:'千分位',percent:'百分比'} as const
export type ChartFormat=keyof typeof chartFormats
export type ChartOptions={type?:ChartType;sort?:ChartSort;colors?:string[];labelPos?:ChartLabelPos;format?:ChartFormat;gap?:number;grid?:boolean}

export function checkChart(input:unknown):ChartOptions{
  if(!input||typeof input!=='object'||Array.isArray(input))throw new CoachError('INVALID_CHART','图表参数须为对象',{field:'chart'})
  const c=input as Record<string,unknown>
  if(Object.keys(c).some(k=>!['type','sort','colors','labelPos','format','gap','grid'].includes(k)))
    throw new CoachError('INVALID_CHART','图表参数只接受 type、sort、colors、labelPos、format、gap、grid',{field:'chart'})
  if(c.type!==undefined&&(typeof c.type!=='string'||!Object.hasOwn(chartTypes,c.type)))throw new CoachError('INVALID_CHART','图表类型可选 '+Object.keys(chartTypes).join('、'),{field:'chart'})
  if(c.sort!==undefined&&(typeof c.sort!=='string'||!Object.hasOwn(chartSorts,c.sort)))throw new CoachError('INVALID_CHART','排序可选 '+Object.keys(chartSorts).join('、'),{field:'chart'})
  if(c.colors!==undefined&&(!Array.isArray(c.colors)||c.colors.length>8||c.colors.some(v=>typeof v!=='string'||!/^[a-f\d]{6}$/i.test(v))))throw new CoachError('INVALID_CHART','colors 须为最多 8 个六位十六进制颜色',{field:'chart'})
  if(c.labelPos!==undefined&&(typeof c.labelPos!=='string'||!Object.hasOwn(chartLabelPos,c.labelPos)))throw new CoachError('INVALID_CHART','标签位置可选 '+Object.keys(chartLabelPos).join('、'),{field:'chart'})
  if(c.format!==undefined&&(typeof c.format!=='string'||!Object.hasOwn(chartFormats,c.format)))throw new CoachError('INVALID_CHART','数值格式可选 '+Object.keys(chartFormats).join('、'),{field:'chart'})
  if(c.gap!==undefined&&(typeof c.gap!=='number'||!Number.isInteger(c.gap)||c.gap<0||c.gap>200))throw new CoachError('INVALID_CHART','gap 须为 0–200 的整数',{field:'chart'})
  if(c.grid!==undefined&&typeof c.grid!=='boolean')throw new CoachError('INVALID_CHART','grid 须为布尔值',{field:'chart'})
  return {...(c.type!==undefined?{type:c.type as ChartType}:{}),...(c.sort!==undefined?{sort:c.sort as ChartSort}:{}),
    ...(c.colors!==undefined?{colors:c.colors as string[]}:{}),...(c.labelPos!==undefined?{labelPos:c.labelPos as ChartLabelPos}:{}),
    ...(c.format!==undefined?{format:c.format as ChartFormat}:{}),...(c.gap!==undefined?{gap:c.gap}:{}),...(c.grid!==undefined?{grid:c.grid}:{})}
}

export const defaultPalette=['204A77','3B7DD8','7FB3E0','A8D4F0','5BA08E','8CC5B2','C4A35A','E0C88A']

export function formatValue(value:number,format?:ChartFormat):string{
  if(format==='percent')return (value*100).toFixed(1)+'%'
  const fixed=Number.isInteger(value)?String(value):String(+value.toFixed(2))
  if(format==='comma'){const neg=fixed.startsWith('-'),[whole,frac]=fixed.replace('-','').split('.');return (neg?'-':'')+whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(frac?'.'+frac:'')}
  return fixed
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
  const unit=10**Math.max(-307,Math.floor(Math.log10((peak||1)/5)))
  const step=([1,2,2.5,5,10].find(n=>n*unit*5>=peak)??10)*unit
  // Leave room for extrema labels above columns and to the right of bars.
  const headroom=pos==='outEnd'?1.12:1
  const max=Math.ceil((peak||1)/step*headroom)*step
  const decimals=node.series.some(s=>s.values.some(v=>!Number.isInteger(v)))
  const format=pie||node.format==='percent'?'0.0%':(node.format==='comma'?'#,##0':'0')+(decimals?'.##':'')
  return {pos,colors,inside,format,step,max,gap:node.gap??60,show:pos!=='none'}
}
