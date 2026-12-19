import {DOMParser,XMLSerializer} from '@xmldom/xmldom'
import type JSZip from 'jszip'
import type {Sheet} from './layout'
import {chartStyle,labelInk} from './chart-options'

// PptxGenJS exposes one label color per chart and defaults a stacked gap of 0 to 50.
// Chart IDs are process-wide, so use creation order, not slide numbers.
export async function styleCharts(zip:JSZip,sheets:Sheet[]){
  const nodes=sheets.flatMap(sheet=>sheet.items.filter(n=>n.kind==='chart'))
  const id=(name:string)=>Number(name.match(/chart(\d+)\.xml$/)![1])
  const parts=zip.file(/^ppt\/charts\/chart\d+\.xml$/).sort((a,b)=>id(a.name)-id(b.name))
  if(parts.length!==nodes.length)throw Error('导出图表数量与排版不一致')
  for(const [i,node] of nodes.entries()){
    const {inside,show,colors,gap,pos}=chartStyle(node)
    const circular=node.chartType==='pie'||node.chartType==='donut'
    const outside=(node.chartType==='bar'||node.chartType==='column'||!node.chartType)&&pos==='outEnd'
    if(!outside&&!circular&&!(inside&&show)&&!(node.chartType==='stacked'&&gap===0))continue
    const part=parts[i]
    const doc=new DOMParser({onError:()=>{throw Error('图表 XML 解析失败')}}).parseFromString(await part.async('string'),'application/xml')
    doc.getElementsByTagName('c:gapWidth')[0]?.setAttribute('val',String(gap))
    // The library hardcodes visible series defaults even when every slice is hidden.
    if(circular){
      for(const tag of ['c:showCatName','c:showPercent']){
        for(const flag of Array.from(doc.getElementsByTagName(tag)))flag.setAttribute('val',show?'1':'0')
      }
    }
    // PptxGenJS strips outEnd on clustered bars. Replace the valid ctr placeholder.
    if(outside||node.chartType==='pie'){
      for(const position of Array.from(doc.getElementsByTagName('c:dLblPos')))position.setAttribute('val','outEnd')
    }
    if(inside&&show){
      const donut=node.chartType==='donut'
      const scopes=doc.getElementsByTagName(donut?'c:dLbl':'c:ser')
      for(const scope of Array.from(scopes)){
        const index=Number(scope.getElementsByTagName('c:idx')[0].getAttribute('val'))
        const labels=donut?scope:scope.getElementsByTagName('c:dLbls')[0]
        labels.getElementsByTagName('c:txPr')[0].getElementsByTagName('a:srgbClr')[0].setAttribute('val',labelInk(colors[index]))
      }
    }
    zip.file(part.name,new XMLSerializer().serializeToString(doc))
  }
}
