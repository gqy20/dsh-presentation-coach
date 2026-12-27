import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const bundle=await build({stdin:{contents:['diagram-edit','model','batch'].map(m=>`export * from './src/studio/${m}'`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {createDeck,applyBatch,parseBackup,reviseDiagram,automaticDiagram}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const deck=(kind='sequence')=>createDeck({pages:[{title:'商队',notes:'保留',canvas:{mode:'free',background:'202122',diagram:{kind,title:'商队',nodes:[{id:'a',label:'客户端'},{id:'b',label:'服务器'},{id:'c',label:'智能体'}],...(kind==='sequence'&&{edges:[{from:'a',to:'b',label:'发起'},{from:'b',to:'a',label:'返回',reply:true}]})}}}]})
const update=(source,...elements)=>applyBatch(source,{updates:[{number:1,elements}]},{scope:'page',numbers:[1]}).deck
const item=(source,id)=>source.pages[0].canvas.items.find(n=>n.id===id)

test('联动图解拖动标题与节点组只计算一次位移，双向消息和生命线跟随，改字后重读保留',()=>{
  const d=deck(),x=item(d,'node-a').x,anchor=item(d,'edge-0').route.points[0][0]
  const changed=update(d,{id:'node-a',x:x+8},{id:'label-a',x:item(d,'label-a').x+8,replace:'UE5',bold:false},{id:'message-0',replace:'请求'})
  const saved=parseBackup(JSON.stringify(changed))
  assert.equal(item(saved,'node-a').x,x+8)
  assert.equal(item(saved,'edge-0').route.points[0][0],anchor+8)
  assert.equal(item(saved,'edge-1').route.points.at(-1)[0],anchor+8)
  assert.equal(item(saved,'life-a').route.points[0][0],anchor+8)
  assert.equal(saved.pages[0].canvas.diagram.nodes[0].label,'UE5')
  assert.equal(saved.pages[0].canvas.diagram.edges[0].label,'请求')
  assert.equal(saved.pages[0].canvas.background,'202122')
  assert.deepEqual(saved.pages[0].adjustments['text-canvas-label-a'],{bold:false})
  assert.equal(item(d,'node-a').x,x)
  assert.equal(d.pages[0].canvas.diagram.nodes[0].label,'客户端')
  const page=reviseDiagram(saved.pages[0],automaticDiagram(saved.pages[0].canvas.diagram))
  assert.equal(page.canvas.items.find(n=>n.id==='node-a').x,x)
  assert.equal(page.notes,'保留')
  assert.equal(page.canvas.diagram.nodes[0].label,'UE5')
  const plain=reviseDiagram(page,null)
  assert.equal(plain.canvas.diagram,undefined)
  assert.deepEqual(plain.canvas.items,page.canvas.items)
})

test('回流线和步骤图转折随节点移动，拒绝拆组、直接移动连线和同组矛盾位移',()=>{
  for(const kind of ['feedback','steps']){
    const d=deck(kind),x=item(d,'node-a').x,y=item(d,'node-a').y
    const changed=update(d,{id:'node-a',y:y+12})
    assert.equal(item(changed,'edge-0').route.points[0][1],item(d,'edge-0').route.points[0][1]+12)
    if(kind==='feedback')assert.equal(item(changed,'edge-2').route.points.at(-1)[1],item(d,'edge-2').route.points.at(-1)[1]+12)
    assert.throws(()=>update(d,{id:'label-a',group:null}),/解除联动/)
    assert.throws(()=>update(d,{id:'edge-0',x:100}),/解除联动/)
    assert.throws(()=>update(d,{id:'label-a',x:x+20},{id:'node-a',x:x+30}),/分别移动/)
  }
})
