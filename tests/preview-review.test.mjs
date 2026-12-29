import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const out=await build({entryPoints:['src/studio/preview-review.ts'],bundle:true,platform:'node',format:'esm',write:false})
const {pixelEvidence,previewReview}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'))
function image(width,height,pixel){
  const data=new Uint8ClampedArray(width*height*4)
  for(let i=0;i<width*height;i++)data.set([...pixel(i%width,Math.floor(i/width)),255],i*4)
  return {width,height,data}
}
const flat=image(72,72,()=>[0,0,0])
const busy=image(72,72,(x,y)=>(x+y)%2?[255,255,255]:[0,0,0])
const patch=image(72,72,(x,y)=>x>=48&&y>=48&&(x+y)%2?[0,0,255]:[0,0,0])
const canvas=img=>({...img,getContext:()=>({getImageData:()=>img})})
const sheet={findings:[],errors:[],items:[]}
test('预览低细节区不依赖白底，黑底和渐变不误报，局部彩色纹理映射到右下区域',()=>{
  for(const pixels of [flat,image(73,68,x=>[x,x,x])]){
    const r=pixelEvidence(pixels)
    assert.equal(r.quietAreaPct,100)
    assert.equal(r.edgePct,0)
    assert.deepEqual(r.edgeShare3x3Pct,Array(9).fill(0))
  }
  const concentrated=previewReview(canvas(patch),sheet)
  assert.deepEqual(concentrated.pixels.edgeShare3x3Pct,[0,0,0,0,0,0,0,0,100])
  assert.equal(concentrated.pixels.quietAreaPct,88.9)
  assert.match(concentrated.checks[0],/右下/)
  const dense=previewReview(canvas(busy),sheet)
  assert.equal(dense.pixels.quietAreaPct,0)
  assert.match(dense.checks[0],/低细节/)
})
test('先处理错误和警告，去重限量，不回传像素或文本正文，不以审美分数代替目检',()=>{
  const items=['title','body'].map(role=>({kind:'text',role,value:'private',size:22}))
  const findings=['suggestion','warning','warning','error'].map(level=>({level,code:level,fix:'修复'.repeat(300),element:'e'.repeat(400)}))
  const result=previewReview(canvas(patch),{...sheet,items,findings})
  assert.deepEqual(result.priority.map(x=>x.level),['error','warning'])
  assert.deepEqual(result.layout,{maxTitlePx:22,maxBodyPx:22})
  assert.equal(result.checks.length,2)
  assert.match(result.visualInspection,/待目检/)
  assert.doesNotMatch(JSON.stringify(result),/private|score|base64/)
  assert.ok(JSON.stringify(result).length<1500)
  const broken={getContext:()=>({getImageData(){throw Error('private')}})}
  for(const result of [previewReview(broken,sheet),previewReview(canvas(busy),{...sheet,mathPending:true})]){
    assert.equal(result.pixels,undefined)
    assert.ok(result.unavailable)
    assert.doesNotMatch(JSON.stringify(result),/private/)
  }
})
