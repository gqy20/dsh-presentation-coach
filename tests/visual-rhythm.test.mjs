import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const result=await build({stdin:{contents:`export * from './src/studio/visual-review';export * from './src/studio/preflight'`,resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false})
const {visualReview,inspectVisual,preflight}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const bg={kind:'rect',x:0,y:0,w:1280,h:720,color:'FFFFFF'}
const body={kind:'text',id:'body',role:'body',value:'内容',x:70,y:140,w:1140,h:40,size:32,bold:false,color:'000000'}
const make=items=>({items,findings:inspectVisual(1,items),errors:[],warnings:[]})
const sample=(lines,chars=30)=>make([bg,...Array.from({length:lines},(_,i)=>({...body,id:`row-${i}`,value:'文'.repeat(chars),y:120+i*44}))])
const deck={pages:[{},{},{},{},{}]}
const sparse=sample(2,4),medium=sample(6),dense=sample(11)

test('局部字色对比度只在纯色背景计算，审计与缩略图使用同一个结果',()=>{
  const runs=[{text:'内',color:'CCCCCC',bold:false},{text:'容',bold:false}]
  const mixed={...body,runs},sheet=make([bg,mixed])
  const report=preflight(deck,[sheet],'both',()=> 'available',[4])
  assert.deepEqual(report.visualReview,visualReview(deck,[sheet],[4]))
  assert.equal(report.visualReview[0].code,'LOW_CONTRAST')
  assert.equal(report.visualReview[0].page,4);assert.equal(report.visualReview[0].element,'body')
  assert.equal(report.risks,1);assert.equal(report.issues.length,1)
  const photo={kind:'image',data:'data:image/png;base64,',x:0,y:0,w:1280,h:720}
  assert.deepEqual(visualReview(deck,[make([bg,photo,mixed])]),[])
  assert.deepEqual(visualReview(deck,[make([bg,photo,{...body,color:'CCCCCC'}])]),[])
})
test('以实际字形宽度判断拥挤，同宽短行不报，密集页不重复报节奏突变',()=>{
  assert.deepEqual(visualReview(deck,[sample(11,2)]),[])
  const issues=visualReview(deck,[sparse,dense,sparse])
  assert.equal(issues.length,1);assert.equal(issues[0].code,'DENSE_TEXT');assert.equal(issues[0].page,2)
  assert.equal(preflight(deck,[dense],'pptx',()=> 'available').risks,0)
})
test('仅连续三张授权的普通页面比较节奏，跳过隐藏、特殊页和中断',()=>{
  const sheets=[sparse,medium,sparse]
  const r=visualReview(deck,sheets,[2,3,4]);assert.equal(r[0].code,'DENSITY_SPIKE');assert.equal(r[0].page,3)
  assert.deepEqual(visualReview(deck,sheets,[1,2,4]),[])
  for(const middle of [{hidden:true},{layout:'cover'},{clip:'a.mp4'},{course:{kind:'divider'}}]){
    assert.deepEqual(visualReview({pages:[{},middle,{}]},[sparse,dense,sparse]),[])
    assert.deepEqual(visualReview({pages:[{},middle,{}]},[sparse,sparse,sparse]),[])
  }
  const repeated=preflight(deck,[sparse,sparse,sparse,sparse],'both',()=> 'available')
  assert.equal(repeated.visualReviewCount,1);assert.equal(repeated.visualReview[0].code,'REPEATED_LAYOUT')
  assert.equal(repeated.issues.length,1)
})
