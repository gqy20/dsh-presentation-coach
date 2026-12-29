import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const out=await build({entryPoints:['src/studio/viewing.ts'],platform:'node',format:'esm',bundle:true,write:false})
const {viewingReview,viewingScale,defaultViewing}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'))
const view={...defaultViewing,mode:'far'}
const text=size=>({kind:'text',id:'label',size,value:'检查库存与通行权限'})
test('远距相对尺寸与 16:9 字框估算可由幕布和距离复算',()=>{
  const {scale,mm,angle}=viewingScale(view)
  assert.ok(scale>.5&&scale<.53)
  assert.equal(Math.round(mm*21),44)
  assert.equal(angle(21).toFixed(1),'18.7')
  assert.equal(viewingScale({...view,meters:2}).scale,1)
  assert.equal(viewingScale({...view,mode:'gray'}).scale,1)
  for(const invalid of [{width:360},{meters:0},{inches:NaN},{mode:'unknown'}])assert.throws(()=>viewingScale({...view,...invalid}),/观看环境/)
})
test('路径使用实际笔宽，忽略 1 px 包围盒、不可见图形与截图像素',()=>{
  const rect={kind:'rect',w:280,h:1}
  const sheet={items:[{...rect,route:{width:3}},{...rect,route:{width:2}},rect,{...rect,opacity:0},{kind:'image',data:'private'}]}
  const check=viewingReview(sheet,view)
  assert.equal(check.lines,1)
  assert.equal(check.thinnest.width,1)
  assert.equal(viewingReview(sheet,{...view,meters:4}).lines,0)
  assert.equal(viewingReview(sheet,{...view,meters:4,width:640}).lines,2)
  assert.doesNotMatch(JSON.stringify(check),/private/)
})
test('检查混排字号和分辨率，最多返回三处小字，源稿保持不变',()=>{
  const sheet={items:[text(52),text(21),text(19),text(17),{...text(35),runs:[{text:'不同字号',size:15}]}]}
  const snapshot=structuredClone(sheet),report=viewingReview(sheet,view)
  assert.equal(report.smallText,4)
  assert.deepEqual(report.examples.map(item=>item.size),[15,17,19])
  assert.equal(viewingReview(sheet,{...view,meters:2,width:640}).smallText,4)
  assert.equal(viewingReview(sheet,{...view,meters:2}).smallText,0)
  assert.deepEqual(sheet,snapshot)
})
