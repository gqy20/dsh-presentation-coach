import {writeStory} from './chart-native'
import {chartFrame,barLabels,lineLabels,linePlot,radialLabels} from './chart-labels'
import {DOMParser,XMLSerializer} from '@xmldom/xmldom'
import JSZip from 'jszip'
import type {Sheet} from './layout'
import {chartStyle,labelInk} from './chart-options'

// PptxGenJS exposes one label color per chart and defaults a stacked gap of 0 to 50.
// Chart IDs are process-wide, so use creation order, not slide numbers.
export async function styleCharts(zip:JSZip,sheets:Sheet[]){
  // PptxGenJS 4 can emit ref="A1:B3'". Keynote silently drops the entire
  // chart when the embedded workbook contains this invalid table range.
  for(const file of zip.file(/^ppt\/embeddings\/[^/]+\.xlsx$/i)){
    const book=await JSZip.loadAsync(await file.async('uint8array'))
    let changed=false
    for(const table of book.file(/^xl\/tables\/table\d+\.xml$/)){
      const xml=await table.async('string')
      const fixed=xml.replace(/(<table\b[^>]*\bref="[A-Z]+\d+:[A-Z]+\d+)'"/,'$1"')
      if(fixed!==xml){book.file(table.name,fixed);changed=true}
    }
    if(changed)zip.file(file.name,await book.generateAsync({type:'uint8array',compression:'DEFLATE'}))
  }
  const nodes=sheets.flatMap(sheet=>sheet.items.filter(n=>n.kind==='chart'))
  const id=(name:string)=>Number(name.match(/chart(\d+)\.xml$/)![1])
  const parts=zip.file(/^ppt\/charts\/chart\d+\.xml$/).sort((a,b)=>id(a.name)-id(b.name))
  if(parts.length!==nodes.length)throw Error('导出图表数量与排版不一致')
  for(const [i,source] of nodes.entries()){
    if(source.story){await writeStory(zip,parts[i].name,source);continue}
    const {chart:node}=chartFrame(source)
    const {inside,show,colors,gap,pos,max}=chartStyle(node)
    const circular=node.chartType==='pie'||node.chartType==='donut'
    const outside=(node.chartType==='bar'||node.chartType==='column'||!node.chartType)&&pos==='outEnd'
    const line=node.chartType==='line'&&show
    const bars=!circular&&node.chartType!=='line'&&show?barLabels(node,gap,max):undefined
    if(!bars&&!line&&!outside&&!circular&&!(inside&&show)&&!(node.chartType==='stacked'&&gap===0))continue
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
    const tag=(name:string,val?:string)=>{
      const element=doc.createElementNS('http://schemas.openxmlformats.org/drawingml/2006/chart','c:'+name)
      if(val!==undefined)element.setAttribute('val',val)
      return element
    }
    if(bars){
      for(const [j,ser] of Array.from(doc.getElementsByTagName('c:ser')).entries()){
        const labels=ser.getElementsByTagName('c:dLbls')[0]
        const before=labels.firstChild
        const visible=node.chartType==='column'?bars.show[j]:[...bars.show[j]].reverse()
        visible.forEach((keep,k)=>{
          if(keep)return
          const point=tag('dLbl')
          point.appendChild(tag('idx',String(k)))
          point.appendChild(tag('delete','1'))
          labels.insertBefore(point,before)
        })
      }
    }
    if(line){
      const plan=lineLabels(node,max,linePlot(node))
      for(const [j,ser] of Array.from(doc.getElementsByTagName('c:ser')).entries()){
        const labels=ser.getElementsByTagName('c:dLbls')[0]
        const before=labels.firstChild
        for(const [index,placement] of plan[j].entries()){
          if(placement?.position==='t')continue
          const point=tag('dLbl')
          point.appendChild(tag('idx',String(index)))
          if(placement){
            // Office fills omitted point-level flags with its own defaults, including
            // category, series name and legend key. Copy the series' label format.
            for(const child of Array.from(labels.childNodes)){
              if(child.nodeName==='c:dLblPos')point.appendChild(tag('dLblPos',placement.position))
              else if(['c:numFmt','c:spPr','c:txPr','c:showLegendKey','c:showVal','c:showCatName',
                'c:showSerName','c:showPercent','c:showBubbleSize'].includes(child.nodeName)){
                point.appendChild(child.cloneNode(true))
              }
            }
          }else point.appendChild(tag('delete','1'))
          labels.insertBefore(point,before)
        }
      }
    }
    const external=circular?radialLabels(node):undefined
    if(external){
      for(const flag of Array.from(doc.getElementsByTagName('c:showLeaderLines')))flag.setAttribute('val','1')
      for(const label of Array.from(doc.getElementsByTagName('c:dLbl'))){
        const index=label.getElementsByTagName('c:idx')[0]
        const point=external[Number(index.getAttribute('val'))]
        const layout=tag('layout'),manual=tag('manualLayout')
        for(const axis of ['x','y'])manual.appendChild(tag(axis+'Mode','edge'))
        // Office anchors the top left of the native two-line label, not its center.
        manual.appendChild(tag('x',String(point.x/node.w-.045)))
        manual.appendChild(tag('y',String((point.y-26)/node.h)))
        layout.appendChild(manual)
        label.insertBefore(layout,index.nextSibling)
      }
    }
    if(inside&&show&&!external){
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
