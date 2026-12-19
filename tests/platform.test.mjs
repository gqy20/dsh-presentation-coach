import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {DOMParser} from '@xmldom/xmldom'
import JSZip from 'jszip'
import {renderPptx} from '../workspace-assets/studio.js'

const bundle=await build({stdin:{contents:"export * from './src/pptx/deck';export * from './src/workspace/capabilities';export * from './src/studio/geometry';export * from './src/studio/model'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {parseDeck,capabilities,fontFamily,fromCourse}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
globalThis.DOMParser=DOMParser
globalThis.XMLDocument=new DOMParser().parseFromString('<x/>','application/xml').constructor

test('仅 Windows 宿主尝试 Office 转换，字体链包括 Mac 中文字体',()=>{
  assert.equal(capabilities('win32').office,true)
  for(const name of ['darwin','linux','other'])assert.equal(capabilities(name).office,false)
  assert.match(fontFamily(),/PingFang SC/)
  assert.match(fontFamily('Consolas'),/Menlo/)
})

function sample(kind){
  return fromCourse('<!-- L2-P04 S0 reference | 1min | 来源: 测试 -->\n## 1.1 演示\n<!-- _class: '+kind+' -->\n|地区|人数|\n|---|---|\n|华东|40|\n|华南|60|','')
}
const open=async buffer=>(await parseDeck(buffer,{fileName:'测试.pptx'})).slides[0].shapes
test('内置试讲读取六类原生图表的缓存，保留顺序和原数值',async()=>{
  for(const type of ['bar','column','stacked','line','pie','donut']){
    const deck=sample('chart')
    deck.pages[0].chart={type}
    const shape=(await open(await renderPptx(deck))).find(n=>n.chart)
    assert.equal(shape?.chart.chartType,type)
    assert.deepEqual(shape.chart.labels,['华东','华南'])
    assert.deepEqual(shape.chart.series[0].values,[40,60])
    assert.match(JSON.stringify(shape.paragraphs),/华东.*40/)
  }
})

test('内置试讲保留原生表格行列，缺失图表数据时明确提示',async()=>{
  const table=sample('pivot')
  table.pages[0].pivot={rows:'地区',value:'人数'}
  const rows=(await open(await renderPptx(table))).find(n=>n.rows)?.rows
  assert.deepEqual(rows[1],['华东','40'])
  const zip=await JSZip.loadAsync(await renderPptx(sample('chart')))
  const part=zip.file(/^ppt\/charts\/chart\d+\.xml$/)[0]
  zip.remove(part.name)
  const shapes=await open(await zip.generateAsync({type:'arraybuffer'}))
  assert.ok(shapes.some(n=>n.unavailable&&n.paragraphs.length===0))
})

test('内置试讲重新打开导出图表时保留科学计数和指定小数位',async()=>{
  for(const [format,digits] of [['scientific',2],['percent',3],['comma',0]]){
    const deck=sample('chart')
    deck.pages[0].chart={type:'column',format,digits}
    const {chart}=(await open(await renderPptx(deck))).find(n=>n.chart)
    assert.equal(chart.format,format)
    assert.equal(chart.digits,digits)
    assert.deepEqual(chart.series[0].values,[40,60])
  }
})
