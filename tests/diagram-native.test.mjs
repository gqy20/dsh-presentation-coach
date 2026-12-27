import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const result=await build({stdin:{contents:['canvas','diagram-native','batch','layout','model','project-files','design-help'].map(n=>`export * from './src/studio/${n}'`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {diagramOf,canvasOf,createDeck,layout,parseBackup,applyBatch,studioHelp}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const nodes=[{id:'n0',label:'计划'},{id:'n1',label:'执行'}]
const source={title:'决策',kind:'feedback',nodes}
const diagram=diagramOf(source)
test('语义输入校验拓扑、标识和色板，生成闭环',()=>{
  assert.deepEqual(diagram.edges,[{from:'n0',to:'n1'},{from:'n1',to:'n0'}])
  for(const patch of [{edges:[]},{nodes:[nodes[0],nodes[0]]},{kind:'sequence'},{palette:{accent:'red'}},{kind:'unknown'},{edges:diagram.edges.slice().reverse()},{nodes:[nodes[0],{id:'a',label:'x',x:Infinity}]}])assert.throws(()=>diagramOf({...source,...patch}))
  assert.throws(()=>canvasOf({mode:'free',diagram,recipe:{}}))
  assert.throws(()=>canvasOf({mode:'free',items:[{kind:'rect',id:'r',color:'000000',x:1,y:1,w:12,h:12,route:{width:3,points:[[1,1],[13,13]]},arrow:'left'}]}))
})
test('新图继承项目色板，显式主题优先，普通画布不会被自动转成图解',()=>{
  const palette={accent:'ABCDFE',background:'082936'}
  const original=createDeck({design:{visual:{palette}},pages:[{title:'图解',canvas:{mode:'free',diagram}}]})
  const linked=original.pages[0].canvas
  assert.deepEqual(linked.diagram.palette,palette)
  assert.equal(linked.items.find(i=>i.id==='edge-0').color,palette.accent)
  assert.equal(canvasOf({mode:'free',items:linked.items}).diagram,undefined)
  assert.equal(canvasOf({mode:'free',diagram:{...diagram,theme:'light'}},palette).background,'FAFAF7')
  const saved=applyBatch(original,{updates:[{number:1,canvas:{mode:'free',diagram:{...source,palette:{accent:'FF4455'}}}}]},{scope:'all',numbers:[1]}).deck
  assert.deepEqual(saved.pages[0].canvas.diagram.palette,{...palette,accent:'FF4455'})
})
test('帮助示例和 Mermaid 通过批改、保存、重读，保留讲稿与节号',()=>{
  const original=createDeck({pages:[{title:'决策',notes:'原备注',section:'1.3',seconds:42}]})
  for(const canvas of [JSON.parse(studioHelp('canvas.diagram').match(/例 (\{.*?\})。/)[1]).updates[0].canvas,{mode:'free',diagram:source},{mode:'free',mermaid:'flowchart LR\nA[接收] --> B[记录]'}]){
    const {deck}=applyBatch(original,{updates:[{number:1,canvas}]},{scope:'all',numbers:[1]})
    const saved=parseBackup(JSON.stringify(deck))
    assert.deepEqual(saved.pages[0].canvas,deck.pages[0].canvas)
    for(const k of ['notes','seconds','section','id'])assert.equal(saved.pages[0][k],original.pages[0][k])
    assert.deepEqual(layout(saved,0).errors,[])
  }
})
