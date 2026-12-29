import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const {outputFiles}=await build({stdin:{contents:['model','canvas','layout','batch'].map(name=>`export * from './src/studio/${name}'`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {blank,canvasOf,layout,applyBatch,parseBackup}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const page=(source=false)=>({...blank(source?'参考':'目标'),notes:'保留讲稿',canvas:canvasOf({mode:'free',background:source?'F9F9F9':'FFFFFF',items:[
  {kind:'text',id:source?'header':'main',role:'title',text:source?'原文':'新标题',x:source?144:88,y:50,w:source?550:650,h:72,font:source?'Songti SC':'PingFang SC',size:source?38:32,bold:source,color:source?'0B4A30':'111111'},
  {kind:'text',id:'note',text:source?'来源':'新注释',x:source?88:77,y:600,w:340,h:44,size:22,color:'111111',locked:!source},
  {kind:'image',id:'hero',role:'figure',ref:source?'assets/a.png':'assets/b.png',fit:'contain',x:source?400:500,y:180,w:source?480:220,h:240}
]})})
const deck=(...pages)=>({name:'样页试验',theme:'jade',pages,assets:Object.fromEntries(['a','b'].map((k,i)=>['assets/'+k+'.png',{data:'data:image/png;base64,'+['AAAA','BBBB'][i],ratio:i?1:2}]))})
const run=(d,extra={},access={scope:'selected',numbers:[1,2]})=>applyBatch(d,{restyle:{reference:1,pages:[2],...extra}},access)
const get=(d,id)=>layout(d,1).items.find(n=>n.id===id)
test('只复制同角色的外观和布局，不复制原文、图片或锁定内容，保持原生可编辑',()=>{
  const d=deck(page(true),page()),before=structuredClone(d)
  for(const mode of ['style','layout','both',undefined]){
    const result=run(d,{mode}),next=result.deck
    assert.deepEqual(result.standardized,[2]);assert.deepEqual(d,before)
    assert.equal(next.pages[0],d.pages[0]);assert.equal(next.assets,d.assets);assert.equal(next.design,d.design)
    assert.deepEqual(next.pages[1].canvas,d.pages[1].canvas);assert.equal(next.pages[1].notes,'保留讲稿')
    const title=get(next,'text-canvas-main'),image=get(next,'image-canvas-hero')
    assert.equal(title.value,'新标题');assert.equal(title.x,mode==='style'?88:144)
    assert.equal(title.size,mode==='layout'?32:38);assert.equal(title.font,mode==='layout'?'PingFang SC':'Songti SC')
    assert.equal(title.color,mode==='layout'?'111111':'0B4A30');assert.equal(title.bold,mode!=='layout')
    assert.equal(layout(next,1).items[0].color,mode==='layout'?'FFFFFF':'F9F9F9')
    assert.equal(image.asset,'assets/b.png');assert.equal(image.w,image.h);assert.equal(image.w,mode==='style'?220:240)
    assert.deepEqual(get(next,'text-canvas-note'),get(d,'text-canvas-note'))
    assert.deepEqual(parseBackup(JSON.stringify(next)).pages[1].adjustments,next.pages[1].adjustments)
    assert.throws(()=>run(next,{mode}),/没有可安全复用/)
  }
})
test('要点页从最终排版提取手调标题，正文数量不同只复用统一样式',()=>{
  const d=deck({...blank('原始话题'),body:'原始证据',textColor:'004422'}, {...blank('新话题'),body:'新证据\n新结论'})
  const title=layout(d,0).items.find(i=>i.origin?.field==='title')
  d.pages[0].adjustments={[title.id]:{x:title.x+17,w:title.w-17,color:'114455'}}
  const {deck:next}=run(d),items=layout(next,1).items
  assert.equal(items.find(i=>i.value==='新话题').x,title.x+17)
  for(const i of items.filter(i=>i.origin?.field==='body')){
    assert.equal(i.color,'004422');assert.equal(i.y,get(d,i.id).y)
  }
  assert.equal(next.pages[1].body,d.pages[1].body)
})
test('越权、源页覆盖、混用样式和非法模式均拒绝',()=>{
  const d=deck(page(true),page())
  for(const numbers of [[1],[2]])assert.throws(()=>run(d,{},{scope:'page',numbers}),e=>e.code==='SCOPE_DENIED')
  for(const op of [{pages:[1,2]},{pages:'all'},{pages:undefined},{reference:0},{reference:1.2},{reference:3},{mode:'unknown'},{operation:'bolder'},{palette:'paper-light'},{roles:{title:{bold:true}}},{reference:undefined,mode:'style'}])assert.throws(()=>run(d,op))
})
test('套用后文字溢出时整批拒绝，不修改源稿',()=>{
  const d=deck(page(true),page(),page())
  d.pages[2].canvas.items[0].text='需要单独排版的长标题无法塞进样页的文字框'
  const before=structuredClone(d)
  assert.throws(()=>run(d,{pages:[2,3]},{scope:'all',numbers:[1,2,3]}))
  assert.deepEqual(d,before)
})
test('换底色造成未匹配或锁定文字不可读时拒绝，单独套用布局仍然可用',()=>{
  const d=deck(page(true),page())
  d.pages[0].canvas.background='121212'
  d.pages[0].canvas.items[0].color='FFFFFF'
  d.pages[0].canvas.items[1].color='EEEEEE'
  for(const locked of [true,false]){
    d.pages[1].canvas.items[1].locked=locked
    d.pages[1].canvas.items[1].id=locked?'note':'other'
    assert.throws(()=>run(d),e=>JSON.stringify(e).includes('对比度'))
    assert.equal(layout(run(d,{mode:'layout'}).deck,1).items[0].color,'FFFFFF')
  }
})
test('按同名画布 ID 套用位置时避开未标角色的锁定文本',()=>{
  const d=deck(page(true),page())
  for(const p of d.pages){delete p.canvas.items[0].role;p.canvas.items[0].id='main'}
  d.pages[0].canvas.items[0].x=77;d.pages[0].canvas.items[0].y=600
  d.pages[0].canvas.items[1].y=60
  assert.throws(()=>run(d,{mode:'layout'}),e=>JSON.stringify(e).includes('文字重叠'))
  assert.equal(get(run(d,{mode:'style'}).deck,'text-canvas-main').y,50)
})
