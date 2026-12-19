import {attrOf,childrenOf,collectDescendants,findDescendant,firstChild,parseXml,textContentOf} from './xml'
import {resolveFillColor,type ColorScheme} from './color'
import {defaultPalette,type ChartType} from '../studio/chart-options'
import type {Element as Item} from '../studio/geometry'

export type ImportedChart=Extract<Item,{kind:'chart'}>

// Use only cached values in the package. Never dereference a workbook or external link.
function cached(parent:Element|undefined){
  const points=collectDescendants(parent,'pt')
  const count=Number(attrOf(findDescendant(parent,'ptCount'),'val')??points.length)
  if(!count||points.length!==count||count>100)return
  const result=new Map<number,string>()
  for(const point of points){
    const index=Number(attrOf(point,'idx'))
    const value=textContentOf(firstChild(point,'v'))
    if(!Number.isInteger(index)||index<0||index>=count||result.has(index)||!value)return
    result.set(index,value)
  }
  return Array.from({length:count},(_,i)=>result.get(i)!)
}

export function readChart(xml:string,scheme:ColorScheme):ImportedChart|undefined{
  const root=parseXml(xml).documentElement
  const plot=findDescendant(root,'plotArea')
  if(!plot)return
  const groups=Array.from(plot.children).filter(n=>n.localName.endsWith('Chart'))
  if(groups.length!==1)return
  const group=groups[0]
  const val=(name:string)=>attrOf(firstChild(group,name),'val')
  const horizontal=val('barDir')==='bar'
  let type:ChartType
  switch(group.localName){
    case 'pieChart':type='pie';break
    case 'doughnutChart':type='donut';break
    case 'lineChart':
      if(['stacked','percentStacked'].includes(val('grouping')??''))return
      type='line';break
    case 'barChart':
      if(val('grouping')==='percentStacked'||(!horizontal&&val('grouping')==='stacked'))return
      type=horizontal?(val('grouping')==='stacked'?'stacked':'bar'):'column';break
    default:return
  }
  const sources=childrenOf(group,'ser')
  const circular=type==='pie'||type==='donut'
  if(!sources.length||sources.length>8||circular&&sources.length!==1)return
  const labels=cached(firstChild(sources[0],'cat'))
  if(!labels||labels.length>(circular?8:type==='line'?20:10))return
  const color=(node:Element|undefined,i:number)=>{
    const fill=resolveFillColor(firstChild(node,'spPr'),scheme)
    return fill&&/^#[0-9a-f]{6}$/i.test(fill)?fill.slice(1):defaultPalette[i%defaultPalette.length]
  }
  const series:ImportedChart['series']=[]
  for(const [i,source] of sources.entries()){
    const raw=cached(firstChild(source,'val'))
    const cats=cached(firstChild(source,'cat'))
    if(!cats||cats.length!==labels.length||cats.some((v,j)=>v!==labels[j])||raw?.length!==labels.length)return
    const values=raw.map(Number)
    if(values.some(v=>!Number.isFinite(v)||v<0)||circular&&!values.some(Boolean))return
    const name=textContentOf(findDescendant(firstChild(source,'tx'),'v'))
    series.push({name,values,color:color(source,i)})
  }
  const points=childrenOf(sources[0],'dPt')
  const colors=circular?labels.map((_,i)=>color(points.find(p=>Number(attrOf(firstChild(p,'idx'),'val'))===i),i)):undefined
  const name=collectDescendants(findDescendant(root,'title'),'t').map(textContentOf).join('')
  const dl=findDescendant(group,'dLbls')
  const visible=attrOf(findDescendant(dl,circular?'showPercent':'showVal'),'val')
  const pos=attrOf(findDescendant(dl,'dLblPos'),'val')
  const format=attrOf(findDescendant(dl,'numFmt'),'formatCode')??''
  const fixed=/^(?:#,##)?0(?:\.(0{1,10}))?(?:%|E\+00)?$/i.exec(format)
  const gap=Number(val('gapWidth')??60)
  if(horizontal){labels.reverse();for(const s of series)s.values.reverse()}
  return {kind:'chart',chartType:type,name,series,colors,labels,x:0,y:0,w:1080,h:520,
    ...(fixed?{digits:fixed[1]?.length??0}:{}),
    format:/E\+00$/i.test(format)?'scientific':format.includes('%')?'percent':format.includes(',')?'comma':'general',
    labelPos:visible!=='1'&&visible!=='true'?'none':pos==='ctr'||pos==='inEnd'?pos:'outEnd',
    grid:!!findDescendant(plot,'majorGridlines'),gap:Number.isFinite(gap)?Math.max(0,Math.min(gap,200)):60}
}
