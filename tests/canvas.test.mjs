import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({stdin:{contents:['canvas','model','layout','project-files','batch','media','selection'].map(name=>`export * from './src/studio/${name}'`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {createDeck,layout,canvasOf,applyBatch,batchRefs,parseBackup,projectFiles,parseMarkdown,loadAssets,markdown,checkpoint,project}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const access={scope:'page',numbers:[1]},ref='assets/bridge.png'
const pic={ratio:2,data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGBbnRc7QAAAABJRU5ErkJggg=='}
const label={id:'title',kind:'text',text:'断桥',role:'title',font:'Songti SC',size:80,x:50,y:100,w:600,h:110,color:'FFFFFF',group:'heading'}
const hero={kind:'image',id:'hero',ref,x:0,y:0,w:1280,h:720,focusX:1,fit:'cover'}
const stripe={id:'rule',kind:'rect',color:'F09043',x:50,y:235,w:100,h:3,group:'heading'}
const canvas={mode:'free',background:'193E34',items:[hero,label,stripe]}
const deck=()=>createDeck({pages:[{title:'断桥',canvas,notes:'保留讲稿'}],assets:{[ref]:pic}})
const patch=(source,...elements)=>applyBatch(source,{updates:[{number:1,elements}]},access).deck
const named=(source,id)=>layout(source,0).items.find(i=>i.id.endsWith('-canvas-'+id))

test('混合图表页可关闭课程标题编号，原始节号保留',()=>{
  const d=createDeck({design:{numbering:false},pages:[{title:'概率变化',section:'3.3',layout:'course',variant:'chart',body:'时间 | 概率\n当天 | 1\n次日 | 0.5',canvas:{mode:'overlay',items:[label]}}]})
  assert.equal(d.pages[0].section,'3.3')
  assert.ok(layout(d,0).items.some(n=>n.kind==='text'&&n.value==='概率变化'))
})

test('框选封面标题跳过底图和渐变，单击仍可选中遮罩',async()=>{
  const {pick}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
  const items=layout(deck(),0).items
  items.splice(2,0,{kind:'rect',id:'rect-canvas-shade',x:0,y:0,w:800,h:720,gradient:{to:'000000',fromOpacity:.8,toOpacity:0}})
  assert.deepEqual(pick(items,{x:30,y:90,w:650,h:130}).map(n=>n.id),['text-canvas-title'])
  assert.equal(pick(items,{x:20,y:50,w:1,h:1}).at(-1).id,'rect-canvas-shade')
})

test('自由画布稳定 ID、独立文字、焦点裁剪、组移动、锁定和撤销',()=>{
  const before=deck(),saved=checkpoint(project(before),'原画')
  assert.equal(layout(before,0).items.length,4)
  assert.equal(layout(before,0).items[0].color,'193E34')
  assert.equal(named(before,'hero').crop.x,1-1280/720/2)
  const moved=patch(before,{id:'title',replace:'报信',x:120,layer:'front',bold:true})
  assert.equal(named(moved,'title').id,'text-canvas-title')
  assert.equal(named(moved,'title').value,'报信')
  assert.equal(named(moved,'title').x,120)
  assert.equal(named(moved,'rule').x,120)
  assert.equal(named(moved,'title').bold,true)
  assert.equal(moved.pages[0].notes,'保留讲稿')
  assert.equal(named(saved.versions[0].deck,'title').value,'断桥')
  const locked=patch(moved,{id:'rule',locked:true})
  assert.throws(()=>patch(locked,{id:'title',y:120}),/锁定/)
  assert.throws(()=>patch(locked,{id:'rule',w:123}),/锁定/)
  const detached=patch(locked,{id:'rule',locked:false,group:null},{id:'title',x:150})
  assert.equal(named(detached,'rule').x,120)
  assert.equal(named(detached,'title').x,150)
  const edited=patch(detached,{id:'hero',layer:'front'})
  assert.equal(layout(edited,0).items.at(-1).asset,ref)
  const restored=patch(edited,{id:'hero',layer:'back'})
  assert.equal(layout(restored,0).items[1].asset,ref)
  assert.equal(named(patch(restored,{id:'title',reset:true}),'title').x,50)
  assert.deepEqual(parseBackup(JSON.stringify(restored)).pages,restored.pages)
  assert.deepEqual(parseMarkdown(markdown(restored)).pages[0].layerOrder,restored.pages[0].layerOrder)
})

test('项目源稿使用相对素材引用，无损往返与裁剪重算',async()=>{
  const before=patch(deck(),{id:'hero',w:720})
  assert.equal(named(before,'hero').crop.size,.5)
  const {files,text}=await projectFiles(before)
  assert.equal(files.size,1)
  assert.doesNotMatch(text,/base64/)
  const reopened=await loadAssets(parseMarkdown(text),key=>files.get(key),async data=>({data,ratio:2}))
  assert.equal(named(reopened,'hero').data,pic.data)
  assert.equal(named(reopened,'hero').crop.size,.5)
  assert.deepEqual((await projectFiles(reopened)).text,text)
})

test('配方与自定义画布走相同的素材权限，允许同页预排后按角色编辑',()=>{
  const source=createDeck({pages:[{title:'一',body:'一'},{title:'二',canvas}],assets:{[ref]:pic}})
  const cover={mode:'free',recipe:{kind:'cover',image:ref,title:['桥断了，','谁去报信？']}}
  for(const value of [canvas,cover]){
    const batch={updates:[{number:1,canvas:value}]}
    assert.deepEqual([...batchRefs(batch)],[ref])
    assert.throws(()=>applyBatch(source,batch,access),/授权/)
    assert.equal(named(applyBatch(source,batch,access,{[ref]:pic}).deck,'hero').asset,ref)
  }
  const edit={updates:[{number:1,canvas:cover,title:'场景',elements:[{role:'title',ordinal:2,replace:'谁先知道？',color:'FF8855'}]}]}
  const result=applyBatch(source,edit,{scope:'all',numbers:[1,2]}).deck
  assert.equal(result.pages[0].title,'场景')
  assert.equal(result.pages[0].canvas.recipe,undefined)
  assert.equal(named(result,'title-1').value,'谁先知道？')
  assert.equal(named(result,'title-1').color,'FF8855')
  assert.equal(result.pages[1],source.pages[1])
  const back=applyBatch(result,{updates:[{number:1,canvas:null}]},access).deck
  assert.equal(back.pages[0].canvas,undefined)
  assert.ok(layout(back,0).items.some(i=>i.value==='场景'))
})

test('叠加画布保留模板元素，模板图片能下移至文字之后',()=>{
  const source=createDeck({pages:[{title:'封面',variant:'paper-header',body:'副标题',images:[{role:'figure',ref}],canvas:{mode:'overlay',items:[stripe]}}],assets:{[ref]:pic}})
  const result=patch(source,{role:'figure',layer:'back',x:0,y:0,w:1280,h:720})
  assert.equal(layout(result,0).items[1].asset,ref)
  assert.ok(layout(result,0).items.some(i=>i.value==='封面'))
  assert.equal(named(result,'rule').w,100)
})

test('拒绝非法元素、路径、遮罩与图层，换行逐行生成可编辑文本',()=>{
  for(const items of [[],[label,label],[{...label,font:'A;url(x)'}],[{...label,x:-1}],[{...hero,ref:'assets/../escape.png'}],[{...hero,ref:'assets/foo.mp4'}],[{...hero,focusX:2}],[{...stripe,arrow:'up'}],[{...stripe,gradient:{to:'FFFFFF',fromOpacity:1,toOpacity:1.5}}]])assert.throws(()=>canvasOf({...canvas,items}))
  const multiline=canvasOf({...canvas,items:[{...label,text:'a\nb',h:200}]})
  assert.deepEqual(multiline.items.map(i=>[i.id,i.text,i.y]),[['title','a',100],['title-line-2','b',200]])
  assert.throws(()=>patch(deck(),{id:'title',layer:'floor'}))
})
