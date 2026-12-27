import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const {outputFiles}=await build({stdin:{contents:`
  export * from './src/studio/model'
  export * from './src/studio/visual-revision'
`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {project,empty,taskCheckpoint,taskUndo,visualRevisions,blank}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const change=(p,name,id='task')=>taskCheckpoint(p,{...p.draft,name},'自动更新',true,id)

test('连续自动改稿合并撤销，每次中间稿均可恢复，重新加载仍能定位原稿',()=>{
  const initial=project(empty())
  const first=change(initial,'一')
  const second=change(first.next,'二')
  assert.equal(first.continued,false)
  assert.equal(second.continued,true)
  assert.equal(first.base,initial.draft)
  assert.equal(second.base,first.base)
  assert.deepEqual(second.next.versions.map(v=>v.deck.name),['二','一',initial.draft.name])
  const reopened=structuredClone(second.next)
  assert.equal(taskUndo(reopened),reopened.versions[2].deck)
  const third=change(reopened,'三')
  assert.equal(third.next.versions[0].task.step,3)
  assert.equal(third.base,taskUndo(reopened))
  assert.equal(first.next.versions[0].task.step,1)
})

test('手动修改、确认候选和新任务均切断前一组撤销',()=>{
  const initial=project(empty())
  const first=change(initial,'一').next
  const manual={...first,draft:{...first.draft,pages:first.draft.pages.map(p=>({...p,notes:'保留手动批注'}))}}
  assert.equal(taskUndo(manual),undefined)
  const next=change(manual,'二')
  assert.equal(next.continued,false)
  assert.equal(taskUndo(next.next).pages[0].notes,'保留手动批注')
  const approved=taskCheckpoint(first,{...first.draft,name:'已确认'},'确认',false).next
  assert.equal(taskUndo(approved),undefined)
  assert.equal(change(approved,'下一次').continued,false)
  const different=change(first,'新任务','other')
  assert.equal(different.continued,false)
  assert.equal(different.base,first.draft)
})

test('视觉标识按页隔离，正文及讲稿独立，图层、隐藏属性及同名素材会更换标识',()=>{
  const imageRef='assets/demo.png'
  const deck={...empty(),assets:{[imageRef]:{ratio:1,data:'data:image/png;base64,YQ=='}},pages:[{...blank('一'),imageRef},blank('二')]}
  const prior=visualRevisions(deck)
  const [a,b]=deck.pages.map(p=>prior.get(p.id).revision)
  const ids=deck=>deck.pages.map(p=>visualRevisions(deck,prior).get(p.id).revision)
  const page=patch=>({...deck,pages:[{...deck.pages[0],...patch},deck.pages[1]]})
  assert.deepEqual(ids(structuredClone(page({body:'正文',notes:'讲稿',seconds:80}))),[a,b])
  for(const patch of [{group:'abc'},{chapter:true},{adjustments:{foo:{x:4}}},{layerOrder:['foo']},{imageRef:undefined},{picture:{ratio:1,data:'abc'}}]){
    const [first,next]=ids(page(patch));assert.notEqual(first,a);assert.equal(next,b)
  }
  const media=ids({...deck,assets:{[imageRef]:{ratio:1,data:'data:image/png;base64,Yg=='}}})
  assert.notEqual(media[0],a);assert.equal(media[1],b)
  const font=ids({...deck,defaultFont:'Georgia'})
  assert.notEqual(font[0],a);assert.notEqual(font[1],b)
})
