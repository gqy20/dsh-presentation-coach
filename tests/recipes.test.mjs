import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:"export * from './src/studio/recipes'; export * from './src/studio/canvas'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false})
const api={exports:{}}
Function('module','require',bundle.outputFiles[0].text)(api,createRequire(import.meta.url))
const {canvasOf,recipeExamples,validateRecipe,recipeItems,canvasRefs,drawCanvas}=api.exports
const canvas=recipe=>canvasOf({mode:'free',background:'0C2022',recipe})

test('内置构图示例可转成独立原生元素，序列化往返和再次生成不改编号',()=>{
  for(const [name,recipe] of Object.entries(recipeExamples)){
    assert.equal(name,recipe.kind)
    const sheet=canvas(recipe)
    assert.deepEqual(canvasOf(JSON.parse(JSON.stringify(sheet))),sheet)
    assert.deepEqual(sheet.items,recipeItems(validateRecipe(recipe)))
    assert.equal(new Set(sheet.items.map(item=>item.id)).size,sheet.items.length)
    assert.ok(sheet.items.some(item=>item.role==='title'&&item.kind==='text'))
    assert.equal('recipe' in sheet,false)
    const assets=Object.fromEntries(canvasRefs(sheet).map(ref=>[ref,{data:'data:image/png;base64,AA==',ratio:16/9}]))
    const drawing=[],errors=[]
    drawCanvas(sheet,assets,drawing,errors)
    assert.deepEqual(errors,[])
    assert.equal(drawing.length,sheet.items.length)
  }
})

test('封面先铺满原图再叠渐变和两行独立标题，双图对比保留两个原图引用',()=>{
  const {items}=canvas(recipeExamples.cover)
  assert.equal(items[0].kind,'image')
  assert.equal(items[0].w,1280)
  assert.equal(items[0].h,720)
  assert.equal(items[1].gradient.toOpacity,0)
  assert.equal(items.filter(n=>n.role==='title').length,2)
  const comparison=canvas(recipeExamples.comparison)
  assert.deepEqual(canvasRefs(comparison),['assets/before.png','assets/after.png'])
  assert.deepEqual(comparison.items.filter(n=>n.role==='time').map(n=>n.text),['08:00','11:00'])
})

test('三泳道时序图保留反向消息和同一发送方的并行两路回执',()=>{
  const recipe={...recipeExamples.sequence,image:'assets/header.jpg',summary:'验证回执',messages:[
    {from:3,to:2,label:'提交请求'},{from:2,to:3,label:'返回结果',reply:true},{from:2,to:1,label:'同步状态',reply:true}
  ]}
  const {items}=canvas(recipe)
  const arrows=items.filter(n=>n.arrow)
  assert.deepEqual(arrows.map(n=>n.arrow),['left','right','left'])
  assert.equal(arrows[1].y,arrows[2].y)
  assert.ok(arrows[0].y<arrows[1].y)
  assert.equal(items.filter(n=>n.id.startsWith('lifeline-')).length,3)
  assert.equal(items.filter(n=>n.kind==='image').length,1)
  assert.equal(items.find(n=>n.id==='hero').focusY,.55)
  assert.deepEqual(canvas(recipeExamples.feedback).items.filter(n=>n.arrow).map(n=>[n.arrow,n.vertical]),[['right',false],['right',true],['left',false],['left',true]])
})

test('系统泳道支持跨层跳转及反向连接，每条消息有独立通道',()=>{
  const recipe={...recipeExamples.architecture,messages:[{from:1,to:4,label:'跨层'},{from:4,to:1,label:'回传',reply:true}]}
  const {items}=canvas(recipe)
  const tracks=items.filter(n=>n.id.startsWith('track-'))
  const arrows=items.filter(n=>n.arrow)
  assert.equal(tracks.length,4)
  assert.deepEqual(arrows.map(n=>[n.arrow,n.vertical]),[['right',true],['left',true]])
  assert.ok(arrows[0].x<arrows[1].x)
  assert.ok(arrows[0].h>tracks[2].y-tracks[0].y)
})

test('构图拒绝未授权路径、错误端点、过量字段、超长文本与过密消息',()=>{
  const {cover,sequence}=recipeExamples
  for(const image of ['https://example.org/ref.png','../photo.jpg','assets/../photo.png','/assets/x.png','assets/demo.mp4'])assert.throws(()=>canvas({...cover,image}))
  for(const bad of [{from:1,to:1},{from:0,to:2},{from:3,to:4},{from:1,to:2,reply:'yes'},{from:2,to:1,src:'invalid'}]){
    assert.throws(()=>canvas({...sequence,messages:[{...bad,label:'请求'}]}))
  }
  assert.throws(()=>canvas({...cover,title:['一行']}))
  assert.throws(()=>canvas({...cover,ink:'#fff'}))
  assert.throws(()=>canvas({...cover,title:['字'.repeat(50),'短标题']}),/标题过长/)
  assert.throws(()=>canvas({...sequence,image:'assets/header.png',summary:'密集',messages:Array(6).fill(sequence.messages[0])}),/过密/)
  assert.throws(()=>canvas({kind:'__proto__'}))
})
