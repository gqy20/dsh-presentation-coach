import type {ChartOptions,ChartType,StoryOptions} from './chart-options'
import {systems,type SystemId} from './systems'
import type {Element} from './geometry'
export type Chart=Extract<Element,{kind:'chart'}>
export type Story=StoryOptions&{palette:typeof systems.academic.palette;system?:SystemId}
export const storyTypes=['combo','difference','dumbbell','slope','scatter','bubble','error','confidence','waterfall']
export const supportsStory=(type:ChartType)=>storyTypes.includes(type)||['line','column','auto'].includes(type)

export function selectChart(options:ChartOptions,header:string[],title:string,system=false):ChartType{
  if(options.type&&options.type!=='auto')return options.type
  if(!options.type&&!options.intent&&!system&&options.highlight===undefined&&!options.interval&&options.reference===undefined&&!options.unit)return 'bar'
  const n=header.length-1,context=title+' '+header.join(' ')
  if(options.intent)return ({
    trend:'line',gap:'difference',paired:'dumbbell',rank:'slope',relation:n===3?'bubble':'scatter',
    contribution:'waterfall',uncertainty:n===3?'confidence':'error',compare:'column',combo:'combo'
  } as const)[options.intent]
  if(n===3&&/置信|区间|下界|下限|lower|CI\b/i.test(context))return 'confidence'
  if(n===3&&/气泡|规模|大小|bubble|size/i.test(context))return 'bubble'
  if(n===2){
    if(/标准差|误差|标准误|\b(SD|SE)\b/i.test(header[2]))return 'error'
    if(/名次|排名|rank/i.test(context))return 'slope'
    if(/关联|相关|关系|散点|correlation/i.test(context))return 'scatter'
    if(/前后|干预前|改造前|基线|before/i.test(context))return 'dumbbell'
    if(/差距|温差|差值|差异|相差|gap/i.test(context))return 'difference'
    if(/柱线|组合图|combo/i.test(context))return 'combo'
  }
  if(n===1&&/贡献|增减|净增|瀑布|waterfall/i.test(context))return 'waterfall'
  return /时间|日期|时刻|月份|季度|年份|趋势|逐时|time|date|year/i.test(context)?'line':'column'
}

export function storyError(type:ChartType,o:ChartOptions,rows:number[][]){
  const count=rows[0].length
  if(!supportsStory(type)){
    if(o.highlight!==undefined||o.interval||o.reference!==undefined||o.unit)return '请用柱状、折线或分析图表设置高亮、区间、参考线和单位'
    return
  }
  if(typeof o.highlight==='number'&&o.highlight>rows.length||o.interval&&o.interval[1]>rows.length)return '标注行号超出数据范围'
  if(o.highlight==='change'&&rows.length<2)return '相邻变化至少需要两条记录'
  if(o.highlight==='gap'&&(count!==2||!['difference','dumbbell','slope','combo','line','column'].includes(type)))return '最大差距需要两个可比较的数值列'
  if(['difference','dumbbell','slope','scatter','error','combo'].includes(type)&&count!==2)return '此图需要两列数值，见 help chart'
  if(['confidence','bubble'].includes(type)&&count!==3)return '此图需要三列数值，见 help chart'
  if(type==='waterfall'&&count!==1)return '瀑布图仅接受一列有符号增减量'
  if(type==='confidence'&&rows.some(([m,l,h])=>l>m||h<m))return '置信区间须按估计值、下限、上限填写，且下限 ≤ 估计值 ≤ 上限'
  if(type==='error'&&rows.some(r=>r[1]<0))return '误差幅度不能为负'
  if(type==='bubble'&&rows.some(r=>r[2]<=0))return '气泡大小必须为正数'
  if(o.interval&&['scatter','bubble','slope'].includes(type))return '此图没有连续类别轴，请改用单点高亮'
  if(['combo','difference','confidence'].includes(type)&&rows.length<2)return '趋势比较至少需要两条记录'
  if(o.sort&&o.sort!=='none'&&['waterfall','difference','combo','confidence'].includes(type))return '请保留原序，以免改变时间或累积关系'
}

export function supportsParts(chart:Chart){
  return !chart.story||chart.chartType==='column'||chart.chartType==='line'
}

const clean=(v:number)=>Number(v.toPrecision(14))
export function storyStats(n:Chart){
  const type=n.chartType!,o=n.story!,[a,b]=n.series
  let sum=0
  const cumulative=a.values.map(v=>clean(sum+=v))
  const metric=type==='waterfall'?cumulative:['scatter','bubble'].includes(type)?b.values:a.values
  const paired=['difference','slope','dumbbell'].includes(type)
  const gaps=paired||o.highlight==='gap'?a.values.map((v,i)=>clean(Math.abs(v-b.values[i]))):[]
  const argmax=(values:number[])=>values.indexOf(Math.max(...values))
  const peak=argmax(metric),widest=argmax(gaps)
  const changes=metric.map((v,i)=>i?clean(v-metric[i-1]):0)
  const change=argmax(changes.slice(1).map(Math.abs))+1
  const mode=o.highlight??(paired?'gap':type==='waterfall'?'last':['line','column','combo'].includes(type)?'peak':'none')
  const focus=typeof mode==='number'?mode-1:({gap:widest,peak,change,last:metric.length-1,none:-1})[mode]
  const interval=o.interval?.map(i=>i-1)??(mode==='change'?[focus-1,focus]:undefined)
  const compared=mode==='gap'?gaps:metric
  const delta=interval?clean(compared[interval[1]]-compared[interval[0]]):undefined
  return {mode,focus,metric,gaps,cumulative,changes,peak,widest,interval,delta}
}
