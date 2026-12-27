import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const bundle=await build({stdin:{contents:`export * from './quality';export * from './visual-review';export * from './preflight'`,resolveDir:process.cwd()+'/src/studio'},bundle:true,platform:'node',format:'esm',write:false})
const {inspectLayout,inspectVisual,preflight}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const base={x:0,y:0,w:1280,h:720}
const bg={...base,kind:'rect',color:'FFFFFF',id:'bg'}
const photo={...base,kind:'image',data:'data:image/jpeg;base64,',id:'photo'}
const title={kind:'text',id:'heading',role:'title',value:'桥断了，谁去报信？',x:50,y:100,w:1000,h:90,size:40,color:'000000',bold:false}
const sheet=items=>({items,findings:inspectLayout(1,items),errors:[],warnings:[]})

test('完全遮挡可定位到文字和遮挡者，置底后消失，文本框空白处重叠不误报',()=>{
  const covered=sheet([bg,title,photo])
  const {issues}=preflight({pages:[{}]},[covered],'pptx')
  assert.equal(issues[0].code,'TEXT_OCCLUDED')
  assert.equal(issues[0].level,'error')
  assert.equal(issues[0].element,'heading')
  assert.match(issues[0].fix,/photo/)
  assert.deepEqual(inspectLayout(1,[bg,photo,title]),[])
  assert.deepEqual(inspectLayout(1,[bg,title,{...photo,x:600,w:680}]),[])
  assert.equal(inspectVisual(1,[bg,title,{...photo,w:200}])[0].code,'TEXT_PARTLY_OCCLUDED')
  assert.equal(inspectVisual(1,[bg,title,{...bg,w:200},{...bg,x:200,w:1080}])[0].code,'TEXT_OCCLUDED')
  assert.equal(inspectVisual(1,[bg,title,{...bg,y:120,h:3,arrow:'right'}])[0].code,'ARROW_OVER_TEXT')
})

test('检查图像像素透明度和文字背后的有效颜色，不将透明图或渐变直接当成遮挡',()=>{
  const png={...photo,data:'data:image/png;base64,'}
  const sample=alpha=>new Map([[png,()=>({alpha,rgb:[0,0,0]})]])
  assert.deepEqual(inspectVisual(1,[bg,title,png],sample(0)),[])
  assert.equal(inspectVisual(1,[bg,title,png],sample(1))[0].code,'TEXT_OCCLUDED')
  assert.deepEqual(inspectVisual(1,[bg,title,{...bg,opacity:0}]),[])
  assert.equal(inspectVisual(1,[bg,png,title],sample(1))[0].code,'LOW_CONTRAST')
  const shade={...bg,color:'000000',gradient:{to:'000000',fromOpacity:.95,toOpacity:0}}
  const white={...title,color:'FFFFFF'}
  assert.deepEqual(inspectVisual(1,[bg,shade,white]),[])
  assert.equal(inspectVisual(1,[bg,shade,{...white,align:'right'}])[0].code,'LOW_CONTRAST')
  assert.deepEqual(inspectVisual(1,[bg,title,shade]),[])
})

test('单图可编辑性与连续重复构图仅作建议，不跨授权间隔推断',()=>{
  const single=inspectLayout(1,[bg,photo])
  assert.equal(single[0].code,'IMAGE_ONLY')
  assert.equal(single[0].level,'suggestion')
  const report=numbers=>preflight({pages:[{},{},{},{}]},numbers.map(()=>sheet([bg,{...title,role:'body'}])),'pdf',()=> 'available',numbers)
  assert.equal(report([1,2,4]).issues.length,0)
  const repeated=report([2,3,4])
  assert.equal(repeated.issues[0].page,4)
  assert.equal(repeated.risks,0)
})
