import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import JSZip from 'jszip'
import {DOMParser} from '@xmldom/xmldom'
import {renderPptx} from '../workspace-assets/studio.js'

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:['batch','layout','model','quality','geometry','chart-drawing','chart-story','chart-options','systems','animations']
  .map(k=>"export * from './src/studio/"+k+"'").join('\n')},platform:'node',format:'esm',bundle:true,write:false})
const {layout,drawables,createDeck,checkDeck,applyBatch,markdown,parseMarkdown,chartDrawing,storyStats,selectChart,systems,elementReport,checkChart}=
  await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))

const table=(...rows)=>rows.map(r=>'|'+r+'|').join('\n')
const heat=table('时刻|广场|林荫','08:00|29|28','10:00|34|31','12:00|41|35','14:00|46|38','16:00|42|36','18:00|35|32')
const page=(type,body=heat,extra={})=>({variant:'chart',title:'温差在哪个时刻最大？',body,chart:{type,...extra}})
const deck=(pages,system='nature')=>createDeck({pages,design:{visual:{system}}})
const item=(d,i=0)=>layout(d,i).items.find(n=>n.kind==='chart')
const access={scope:'page',numbers:[1]}
const one=table('时刻|温差','08:00|1','10:00|3','12:00|6','14:00|8','16:00|6','18:00|3')
const pairs=table('温度|林荫|广场','地表|38|46','空气|33|34')

test('自动选图、显式覆盖与旧项目默认互不干扰',()=>{
  for(const [intent,type] of Object.entries({gap:'difference',paired:'dumbbell',trend:'line',rank:'slope',relation:'scatter',contribution:'waterfall',uncertainty:'error',combo:'combo',compare:'column'})){
    assert.equal(selectChart({type:'auto',intent},['类别','A','B'],''),type)
  }
  assert.equal(selectChart({type:'auto'},['年份','地表','气温'],'温差'),'difference')
  assert.equal(selectChart({type:'auto'},['地点','温度','标准差'],'比较'),'error')
  assert.equal(selectChart({type:'auto'},['地点','均值','下限','上限'],''),'confidence')
  assert.equal(selectChart({type:'auto'},['地点','X','Y','面积'],'气泡'),'bubble')
  assert.equal(selectChart({type:'line',intent:'gap'},['类别','A','B'],''),'line')
  assert.equal(selectChart({},['时间','温度'],''),'bar')
  const rank=deck([{...page('auto',table('团队|上季|本季','甲|1|2','乙|2|1')),title:'排名变化'}])
  assert.equal(chartDrawing(item(rank)).descending,true)
  assert.throws(()=>deck([page('auto')],'missing'))
  for(const invalid of [{highlight:0},{highlight:'constructor'},{intent:'other'},{interval:[3,1]},{unit:'x\n'},{reference:NaN}])assert.throws(()=>checkChart(invalid))
})

test('文本和表格粘贴可直接生成图表，不改变原始文本',()=>{
  for(const separator of [' | ','\t']){
    const body=['日期,广场,林荫','上午,32,31','下午,38,34'].map(row=>row.replaceAll(',',separator)).join('\n')
    const d=createDeck({pages:[{title:'温差',body,chart:{type:'auto'}}]})
    checkDeck(d)
    assert.equal(item(d).chartType,'difference')
    assert.equal(d.pages[0].body,body)
    assert.equal(storyStats(item(d)).gaps[1],4)
  }
})
test('六种视觉系统贯通版心、主题、源稿与分步播放，改稿重新求最大差距',()=>{
  for(const [system,s] of Object.entries(systems)){
    const d=deck([page('auto',heat,{unit:'°C'}),{variant:'closing',title:'结果',body:'仅限模拟数据'}],system)
    checkDeck(d)
    const n=item(d)
    assert.equal(n.chartType,'difference')
    assert.equal(n.x,s.margin)
    assert.equal(n.series[0].color,s.palette.accent)
    assert.equal(layout(d,1).items[0].color,s.palette.background)
    assert.deepEqual(layout(d,0).findings,[])
    assert.equal(storyStats(n).widest,3)
    assert.match(chartDrawing(n).summary,/14:00.*8°C/)
    assert.equal(d.pages[0].animations[0].build,'focus')
    const report=elementReport(layout(d,0).items,d.pages[0].animations,0)
    assert.equal(report.timeline.length,2)
    assert.match(report.elements.find(e=>e.kind==='chart').insight,/8°C/)
    const copy=parseMarkdown(markdown(d))
    assert.equal(copy.design.visual.system,system)
    const edited=applyBatch(copy,{updates:[{number:1,body:heat.replace('46|38','39|38')}]},access).deck
    assert.match(chartDrawing(item(edited)).summary,/12:00.*6°C/)
    assert.equal(storyStats(item(d)).widest,3)
  }
})
test('区间、参考线、交叉阴影、误差边界与跨零增减',()=>{
  const d=deck([page('column',one,{interval:[4,6],reference:3.5,unit:'°C'}),page('difference',table('时间|甲|乙','一|-2|4','二|5|1')),page('waterfall',table('项目|净增','甲|3','乙|-5','丙|4'))])
  const a=item(d)
  assert.equal(storyStats(a).delta,-5)
  assert.equal(storyStats(a).focus,3)
  assert.ok(drawables([a]).some(v=>v.value==='参考 3.5°C'))
  const cross=chartDrawing(item(d,1))
  assert.equal(cross.nativeBand,false)
  assert.equal(cross.under.filter(n=>n.solid).length,2)
  assert.deepEqual(storyStats(item(d,2)).cumulative,[3,-2,2])
  for(const bad of [page('bubble',heat),page('error',table('类别|均值|误差','一|1|-1')),page('confidence',table('类别|均值|下限|上限','一|1|2|3','二|2|1|3')),
    page('difference',one),page('line',one,{interval:[2,7]}),page('waterfall',one,{sort:'desc'}),page('scatter',heat,{highlight:'gap'})]){
    assert.throws(()=>checkDeck(deck([bad])))
  }
})
test('安全修复和动画编排沿用页授权并保留原始数值与手动动画',()=>{
  const input=page('column',table('类别|数值','甲|0.011','乙|0.012'),{digits:1,highlight:'peak'})
  const d=createDeck({pages:[input,page('line')]})
  const run=(d,operation,pages=[1])=>applyBatch(d,{restyle:{operation,pages}},access).deck
  assert.throws(()=>run(d,'repair',[2]))
  assert.ok(layout(d,0).findings.some(f=>f.code==='CHART_PRECISION'))
  const fixed=run(d,'repair')
  assert.equal(fixed.pages[0].body,d.pages[0].body)
  assert.equal(fixed.pages[0].chart.digits,undefined)
  const narrated=run(fixed,'narrate')
  assert.equal(narrated.pages[0].animations[0].build,'focus')
  assert.throws(()=>run(narrated,'narrate'))
})
test('九类分析图导出真实 DrawingML 和内嵌工作簿，引用与缓存成对存在',async()=>{
  const triple=table('站点|均值|下限|上限','甲 & 乙|4|2|8','丙|5|3|9')
  const pages=[page('difference'),page('column',one),page('dumbbell',pairs),page('slope',pairs),page('combo'),page('scatter'),page('bubble',triple),page('error'),page('confidence',triple),page('waterfall',table('项目|净增','甲|3','乙|-5','丙|4'))]
  const d=deck(pages)
  checkDeck(d)
  const zip=await JSZip.loadAsync(await renderPptx(d))
  const types=await zip.file('[Content_Types].xml').async('string')
  for(const [,part] of types.matchAll(/PartName="\/(.*?)"/g))assert.ok(zip.file(part),part)
  const charts=zip.file(/^ppt\/charts\/chart\d+\.xml$/).sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}))
  assert.equal(charts.length,pages.length)
  const expect=['areaChart','barChart','scatterChart','scatterChart','barChart','scatterChart','bubbleChart','errBars','areaChart','barChart']
  const parse=s=>new DOMParser({onError:(_,message)=>assert.fail(message)}).parseFromString(s,'application/xml')
  for(const [i,part] of charts.entries()){
    const xml=await part.async('string')
    assert.doesNotMatch(xml,/NaN|Infinity|undefined/)
    const doc=parse(xml)
    assert.ok(doc.getElementsByTagName('c:'+expect[i]).length,i+' '+expect[i])
    if([0,4,8].includes(i))assert.ok(xml.includes('<c:lineChart>'))
    if(i===1)assert.ok(xml.includes('<c:dLbls>'))
    if(i===1)assert.match(xml,/<c:dPt><c:idx val="3"\/>.*?C5F577/)
    const rel=await zip.file(part.name.replace('charts/','charts/_rels/')+'.rels').async('string')
    const path=rel.match(/Target="\.\.\/(embeddings\/[^"]+)"/)[1]
    const book=await JSZip.loadAsync(await zip.file('ppt/'+path).async('uint8array'))
    const sheet=await book.file('xl/worksheets/sheet1.xml').async('string')
    parse(sheet)
    if(i===0)assert.match(sheet,/<f>ABS\(B5-C5\)<\/f><v>8<\/v>/)
    if(i===9)assert.match(sheet,/<f>SUM\(B\$2:B3\)<\/f><v>-2<\/v>/)
    for(const f of Array.from(doc.getElementsByTagName('c:f'))){
      const address=f.textContent.split('!')[1].replaceAll('$','').split(':')
      for(const cell of address)assert.ok(sheet.includes('r="'+cell+'"'),cell)
    }
    const slide=await zip.file('ppt/slides/slide'+(i+1)+'.xml').async('string')
    parse(slide)
    assert.match(slide,/<c:chart /)
    if(i===0)assert.equal((slide.match(/delay="indefinite"/g)??[]).length,2)
  }
})
