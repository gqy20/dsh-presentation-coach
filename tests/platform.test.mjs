import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {DOMParser} from '@xmldom/xmldom'
import JSZip from 'jszip'
import {renderPptx} from '../workspace-assets/studio.js'

const bundle=await build({stdin:{contents:"export * from './src/workspace/navigation';export * from './src/pptx/deck';export * from './src/pptx/animations';export * from './src/studio/layout';export * from './src/workspace/capabilities';export * from './src/studio/geometry';export * from './src/studio/model'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {pageOrder,compatibility,readAnimations,layout,parseDeck,capabilities,fontFamily,fromCourse}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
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
    const output=await renderPptx(deck)
    const zip=await JSZip.loadAsync(output)
    const book=await JSZip.loadAsync(await zip.file(/\.xlsx$/)[0].async('uint8array'))
    assert.match(await book.file('xl/tables/table1.xml').async('string'),/\bref="A1:B3"/)
    const shape=(await open(output)).find(n=>n.chart)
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

test('外部 PPTX 读取多重强调、退出与图表分类，不认识的效果明确降级',async()=>{
  for(const exit of ['fadeOut','disappear','flyOut','wipeOut','zoomOut']){
    const deck=sample('chart')
    const target=layout(deck,0).items.find(n=>n.kind==='chart').id
    deck.pages[0].animations=['fade','spin','pulse','blink',exit].map((effect,i)=>({
      target,effect,trigger:i===0?'click':'after',duration:.6,delay:.2,
      ...(i===0?{build:'category'}:{}),...(effect==='flyOut'||effect==='wipeOut'?{direction:'right'}:{})
    }))
    const file=await renderPptx(deck)
    const slide=(await parseDeck(file,{fileName:'动画.pptx'})).slides[0]
    assert.equal(slide.partialMotion,false)
    assert.deepEqual(slide.animations.map(a=>a.effect),['fade','fade','spin','pulse','blink',exit])
    assert.deepEqual(slide.animations.slice(0,2).map(a=>a.officePart.index),[0,1])
    assert.ok(slide.animations.every(a=>a.target===slide.shapes.find(s=>s.chart).motionId))
    assert.deepEqual(slide.animations.slice(2,5).map(a=>a.duration),[.6,.6,.6])
    assert.equal(slide.animations[2].delay,.2)
    assert.equal(slide.animations[2].trigger,'after')
    if(exit==='flyOut'||exit==='wipeOut')assert.equal(slide.animations.at(-1).direction,'right')
    const zip=await JSZip.loadAsync(file)
    const path='ppt/slides/slide1.xml'
    zip.file(path,(await zip.file(path).async('string')).replace('presetID="8"','presetID="999"'))
    assert.ok((await parseDeck(await zip.generateAsync({type:'arraybuffer'}),{fileName:'未知.pptx'})).slides[0].partialMotion)
  }
})

test('外部 PPTX 按原始段号播放，空段不会让后续文字提前出现',()=>{
  const root=new DOMParser().parseFromString('<sld><timing><cTn nodeType="mainSeq"><cTn presetClass="entr" presetID="10" nodeType="clickEffect"><spTgt spid="7"><txEl><pRg st="2" end="3"/></txEl></spTgt></cTn></cTn></timing></sld>','application/xml')
  const {animations}=readAnimations(root.documentElement,[{kind:'text',motionId:'office-7',paragraphs:[0,2,3].map(sourceIndex=>({sourceIndex}))}])
  assert.deepEqual(animations.map(a=>[a.target,a.trigger]),[['office-7-p2','click'],['office-7-p3','with']])
})

test('正式页跳过首尾和连续备用页，保留原页码和主动访问入口',()=>{
  const pages=[true,false,true,true,false,true].map(hidden=>({hidden}))
  for(const doc of [{draft:{pages},numPages:6},{model:{slides:pages},numPages:6}]){
    const order=pageOrder(doc)
    assert.deepEqual(order.main,[2,5])
    assert.deepEqual(order.backup,[1,3,4,6])
    assert.deepEqual([order.first,order.last,order.next(2),order.previous(5)],[2,5,5,2])
    assert.equal(order.next(3),5)
    assert.equal(order.previous(3),2)
    assert.equal(order.next(5),undefined)
  }
  assert.deepEqual(pageOrder({numPages:2}).main,[1,2])
  assert.equal(pageOrder({draft:{pages:[{hidden:true}]},numPages:1}).first,undefined)
})

test('外部 PPTX 导入保留隐藏、图片裁切、旋转及双轴镜像，列出简化页',async()=>{
  const deck=sample('chart')
  deck.pages=[{id:'img',layout:'figure',title:'图片',notes:'',body:'',source:'',seconds:60,
    picture:{ratio:1,data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}}]
  const zip=await JSZip.loadAsync(await renderPptx(deck))
  const path='ppt/slides/slide1.xml'
  const xml=(await zip.file(path).async('string')).replace('<p:sld ','<p:sld show="0" ').replace('<a:stretch>','<a:srcRect l="50000" t="10%" b="10000"/><a:stretch>')
  zip.file(path,xml.replace(/(<p:pic>[\s\S]*?<a:xfrm)/,'$1 rot="5400000" flipH="1" flipV="true"'))
  const model=await parseDeck(await zip.generateAsync({type:'arraybuffer'}),{fileName:'图片.pptx'})
  const slide=model.slides[0],image=slide.shapes.find(s=>s.kind==='image')
  assert.ok(slide.hidden)
  assert.deepEqual(image.crop,{left:.5,top:.1,width:.5,height:.8})
  assert.deepEqual([image.rotation,image.flipH,image.flipV],[90,true,true])
  assert.match(compatibility({model:{slides:[{...slide,partialMotion:true}]}}),/第 1 页有简化内容/)
  model.dispose()
})
