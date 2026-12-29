import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const {outputFiles}=await build({stdin:{contents:['model','canvas','layout','batch'].map(name=>`export * from './src/studio/${name}'`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {blank,canvasOf,layout,applyBatch,parseBackup,markdown,parseMarkdown}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const deck=(...pages)=>({theme:'jade',name:'实验',pages})
const run=(d,input,access={scope:'all',numbers:d.pages.map((_,i)=>i+1)})=>applyBatch(d,input,access).deck
const free=()=>({...blank('测试'),notes:'讲稿',canvas:canvasOf({mode:'free',items:[
  {kind:'text',id:'title',role:'title',text:'标题',x:80,y:30,w:500,h:72,font:'Songti SC',size:40,color:'000000'},
  ...['from-0','to-0','detail-0'].map((id,i)=>({id,kind:'text',text:'角色',x:100+i*200,y:160,w:140,h:50,size:24,color:'000000',group:'row'})),
  {kind:'rect',id:'rule',x:100,y:480,w:900,h:2,color:'FFFF00'},
  {kind:'rect',id:'bar-0',x:100,y:400,w:240,h:20,color:'FFFF00'},
  {kind:'rect',id:'fixed',x:100,y:510,w:120,h:8,color:'ABCDEF',locked:true}
]}),adjustments:{'text-canvas-title':{x:112,color:'000000',bold:true}}})
const diagram=()=>({...blank('图解'),canvas:canvasOf({mode:'free',diagram:{kind:'steps',title:'图解',summary:'结论',nodes:[{id:'a',label:'一'},{id:'b',label:'二'}]}})})
const get=(d,id,index=0)=>layout(d,index).items.find(i=>i.id===id)
const dark={restyle:{pages:'all',palette:'cinematic-dark',preserveImages:true,preserveLayout:true}}
const pass=(operation,pages=[1],extra={})=>({restyle:{operation,pages,...extra}})
test('减轻与精简仅处理可识别的次要视觉元素，保留事实、手调位置和锁定',()=>{
  const d=deck(free(),free()),before=structuredClone(d)
  const q=run(d,pass('quieter')),s=run(d,pass('distill'))
  assert.deepEqual(d,before)
  for(const next of [q,s]){
    assert.equal(next.pages[1],d.pages[1]);assert.equal(next.pages[0].notes,'讲稿')
    assert.deepEqual(next.pages[0].canvas,d.pages[0].canvas)
    assert.deepEqual(get(next,'text-canvas-title'),get(d,'text-canvas-title'))
    assert.deepEqual(get(next,'rect-canvas-fixed'),get(d,'rect-canvas-fixed'))
    assert.notEqual(get(next,'text-canvas-detail-0').color,'000000')
    assert.equal(get(next,'rect-canvas-bar-0').color,'FFFF00')
    assert.deepEqual(parseBackup(JSON.stringify(next)).pages[0].adjustments,next.pages[0].adjustments)
  }
  assert.notEqual(get(q,'text-canvas-detail-0').color,get(s,'text-canvas-detail-0').color)
  assert.throws(()=>run(q,pass('quieter')),/没有可安全调整/)
})
test('轻量化保留次要文字色调，跳过锁定文字，仅回报实际改动页',()=>{
  const page=free(),fixed=free(),id='text-canvas-detail-0'
  page.adjustments[id]={color:'003370'}
  fixed.canvas.items.find(i=>i.id==='detail-0').locked=true
  const d=deck(page,fixed,{...blank('要点'),body:'内容'})
  const result=applyBatch(d,pass('quieter','all'),{scope:'all',numbers:[1,2,3]})
  assert.deepEqual(result.standardized,[1,3])
  const color=get(result.deck,id).color
  assert.notEqual(color,'003370');assert.notEqual(color.slice(0,2),color.slice(4))
  assert.equal(result.deck.pages[1],fixed)
  assert.throws(()=>run(result.deck,pass('quieter','all')),/没有可安全调整/)
})
test('指定重点与深浅背景精修保留文字与几何，不改全局设计',()=>{
  const page=free(),d=deck(page)
  const id='text-canvas-from-0',next=run(d,pass('bolder',[1],{focus:id}))
  assert.equal(get(next,id).bold,true)
  assert.deepEqual(get(next,'text-canvas-to-0'),get(d,'text-canvas-to-0'))
  for(const [background,color] of [['FFFFFF','EEEEEE'],['121212','222222']]){
    const p=free();p.canvas.background=background;p.adjustments['text-canvas-title'].color=color
    const result=run(deck(p),pass('polish','all'))
    const title=get(result,'text-canvas-title')
    assert.notEqual(title.color,color);assert.equal(title.x,112);assert.equal(title.value,'标题')
    assert.equal(result.design,undefined)
    assert.equal(layout(result,0).findings.some(f=>f.code==='LOW_CONTRAST'&&f.element===title.id),false)
  }
})
test('设计操作限定明确目标页，拒绝越权、混合参数和未知重点',()=>{
  const d=deck(free(),free())
  for(const op of ['bolder','distill','quieter','polish'])assert.throws(()=>run(d,pass(op,[2]),{scope:'page',numbers:[1]}),e=>e.code==='SCOPE_DENIED')
  for(const input of [{restyle:{operation:'polish'}},pass('unknown'),pass('quieter',[1],{palette:'paper-light'}),pass('bolder',[1],{focus:'missing'}),pass('bolder',[1,2],{focus:'title'}),pass('polish',[1],{focus:'title'})])assert.throws(()=>run(d,input))
})
test('全稿换色保留手调布局、锁定元素、模板、视频与图解源，支持后续覆盖',()=>{
  const original={...deck(free(),diagram(),{...blank('要点'),body:'内容'},{...blank('播放'),clip:'assets/clip.mp4'}),assets:{'assets/clip.mp4':{data:'data:video/mp4;base64,AAAA',ratio:1}}}
  const before=structuredClone(original),d=run(original,dark)
  assert.deepEqual(original,before)
  assert.equal(d.assets,original.assets)
  assert.equal(d.pages[1].canvas,original.pages[1].canvas)
  assert.equal(d.pages[0].notes,'讲稿')
  d.pages.forEach((_,i)=>assert.equal(layout(d,i).items[0].color,'0C2022'))
  const t=get(d,'text-canvas-title')
  assert.deepEqual([t.x,t.color,t.bold],[112,'FCFBF1',true])
  for(const [id,color] of Object.entries({'text-canvas-from-0':'FF946B','text-canvas-to-0':'93E8CE','text-canvas-detail-0':'B9CFCA','rect-canvas-rule':'4A5F5E','rect-canvas-fixed':'ABCDEF','rect-canvas-bar-0':'FF946B'}))assert.equal(get(d,id).color,color)
  assert.equal(get(d,'rect-canvas-node-a',1).color,'183638')
  const edited=run(d,{updates:[{number:1,elements:[{id:'title',color:'EEFF33'}]}]})
  assert.equal(get(edited,'text-canvas-title').color,'EEFF33')
  assert.equal(get(run(edited,{restyle:{palette:'paper-light'}}),'text-canvas-title').color,'193E34')
})
test('页面覆盖和全稿角色样式可保存、恢复和继承',()=>{
  const d=run(run(deck(free(),free()),dark),{restyle:{pages:[2],palette:{accent:'C0FFEE'},roles:{title:{font:'Arial',size:32,bold:false}}}})
  for(const restored of [d,parseBackup(JSON.stringify(d)),parseMarkdown(markdown(d))]){
    assert.equal(get(restored,'text-canvas-from-0').color,'FF946B')
    assert.equal(get(restored,'text-canvas-from-0',1).color,'C0FFEE')
    assert.equal(get(restored,'text-canvas-title',1).size,32)
    assert.equal(get(restored,'text-canvas-title',1).bold,false)
  }
  const inserted=run(d,{insert:[{after:2,title:'新增',body:'正文'}]})
  assert.equal(layout(inserted,2).items[0].color,'0C2022')
})
test('组合框左锚缩放，单次位移和画布对齐，联动图解重新连线',()=>{
  const d=deck(free(),diagram()),before=structuredClone(d)
  const next=run(d,{transform:{pages:[1],items:[{group:'row',scale:1.2,anchor:'left',dx:10},{role:'title',align:'center'}]}})
  assert.equal(get(next,'text-canvas-title').x,390)
  assert.equal(get(next,'text-canvas-to-0').x,350)
  assert.equal(get(next,'text-canvas-from-0').x,110)
  assert.equal(next.pages[1],d.pages[1])
  const moved=run(d,{transform:{pages:[2],items:[{role:'node',ordinal:1,dy:8}]}})
  assert.equal(get(moved,'rect-canvas-node-a',1).y,get(d,'rect-canvas-node-a',1).y+8)
  assert.notDeepEqual(get(moved,'rect-canvas-edge-0',1),get(d,'rect-canvas-edge-0',1))
  assert.deepEqual(d,before)
})
test('越权、越界、锁定和无效参数均整批拒绝',()=>{
  const d=deck(free(),free()),before=structuredClone(d),access={scope:'selected',numbers:[1]}
  for(const input of [dark,{renumber:true},{updates:[{number:1,section:'2.1'}]},{transform:{pages:[2],items:[{role:'title',dx:10}]}}])assert.throws(()=>run(d,input,access),err=>err.code==='SCOPE_DENIED')
  for(const input of [{...dark,updates:[]},{restyle:{palette:'xx'}},{restyle:{roles:{title:{x:4}}}},{restyle:{palette:{accent:'#abc'}}},{restyle:{pages:[1,1],palette:'paper-light'}},{transform:{items:[{group:'row',dx:900}]}},{transform:{items:[{id:'fixed',dx:10}]}},{transform:{items:[{id:'missing',dx:10}]}}])assert.throws(()=>run(d,input))
  assert.deepEqual(d,before)
})
test('按 figure 变换保留图片，按实际可见边界对齐',()=>{
  const ref='assets/test.png'
  const page={...blank('图片'),canvas:canvasOf({mode:'free',items:[{kind:'image',id:'hero',ref,fit:'contain',x:80,y:80,w:400,h:400}]})}
  const original={...deck(page),assets:{[ref]:{data:'data:image/png;base64,AAAA',ratio:2}}}
  const d=run(original,dark)
  assert.deepEqual(get(d,'image-canvas-hero'),get(original,'image-canvas-hero'))
  const moved=run(d,{transform:{items:[{role:'figure',dy:20},{role:'figure',scale:1.1,anchor:'left'}]}})
  const image=get(moved,'image-canvas-hero')
  assert.equal(image.x,80)
  assert.ok(Math.abs(image.y-190)<.01&&Math.abs(image.w-440)<.01&&Math.abs(image.h-220)<.01)
  assert.equal(image.data,original.assets[ref].data)
})
