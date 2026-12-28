import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const bundle=await build({entryPoints:['src/studio/preflight.ts'],bundle:true,format:'esm',platform:'node',write:false})
const {preflight}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const bg={kind:'rect',x:0,y:0,w:1280,h:720,color:'0C2022'}
const title={kind:'text',id:'title',role:'title',value:'标题',x:64,y:40,w:800,h:72,size:52,bold:false,color:'FCFBF1'}
const sheet=(...items)=>({items,findings:[],errors:[],warnings:[]})
const audit=(pages,sheets,selected)=>preflight({pages},sheets,'pptx',()=> 'available',selected)
test('视频页纳入背景、标题及同角色强调色统计，字重使用最终字形，建议不阻塞导出',()=>{
  const action={...title,role:'from',id:'condition',color:'FF946B',y:300}
  const report=audit([{}, {}, {clip:'sample.mp4'}],[sheet(bg,title,action),sheet({...bg,color:'0c2022'},title,action),
    sheet({...bg,color:'FFFFFF'},{...title,runs:[{text:'标题',bold:true,color:'000000'}]},{...action,color:'AA3300'})])
  assert.deepEqual(report.visualAudit.distribution.background,[{value:'0C2022',count:2,pages:[1,2]},{value:'FFFFFF',count:1,pages:[3]}])
  assert.deepEqual(report.visualReview.map(i=>i.code).sort(),['ACCENT_COLOR','BACKGROUND_COLOR','TITLE_COLOR','TITLE_WEIGHT'])
  assert.ok(report.visualReview.every(i=>i.page===3))
  assert.equal(report.risks,0)
})
test('图像审核定位实际裁切、过小插图，忽略背景、标志与隐藏页',()=>{
  const img={kind:'image',usage:'figure',id:'shot',data:'data:image/png;base64,AA==',x:10,y:50,w:220,h:140,crop:{x:.2,y:0,size:.6,sizeY:1}}
  const report=audit([{},{hidden:true}], [sheet(bg,img,{...img,usage:'logo'},{...img,usage:'background',x:0,y:0,w:1280,h:720}),sheet(bg,img)])
  assert.deepEqual(report.visualReview.map(i=>[i.code,i.page,i.element]),[['FIGURE_CROP',1,'shot'],['SMALL_FIGURE',1,'shot']])
  assert.match(report.visualReview[0].message,/40%/)
  assert.deepEqual(report.visualAudit.distribution,{})
})
test('节号兼容自动编号与同组续页，不跨未授权页或隐藏页推断',()=>{
  const pages=[{id:'a',section:'5.3'},{id:'b'},{id:'c',section:'5.3'},{id:'d',section:'5.6'}]
  const checks=(pages,selected)=>audit(pages,(selected??pages).map(()=>sheet(bg)),selected).visualReview.map(i=>[i.page,i.code])
  assert.deepEqual(checks(pages),[[3,'SECTION_REPEAT'],[4,'SECTION_GAP']])
  assert.deepEqual(checks(pages,[1,3]),[])
  assert.deepEqual(checks([pages[0],{id:'a2',group:'a'}]),[])
  assert.deepEqual(checks([pages[0],{...pages[1],hidden:true},pages[2]]),[])
  const restricted=audit([pages[0],{get section(){throw Error('越权')}},pages[2]],[sheet(bg),sheet(bg)],[1,3])
  assert.deepEqual(restricted.visualAudit.distribution.background[0].pages,[1,3])
})
