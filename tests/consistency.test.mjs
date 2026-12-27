import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const {outputFiles}=await build({stdin:{contents:['model','canvas','layout','consistency'].map(name=>`export * from './src/studio/${name}'`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {blank,canvasOf,layout,standardize}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const deck=(...pages)=>({theme:'jade',name:'实验',pages})
const label=(id,text,y,size,role='body')=>({kind:'text',id,role,text,x:64,y,w:1152,h:Math.ceil(size*1.32),size,font:'PingFang SC',color:'FCFBF1'})
function free(){
  const title='桥断了，谁还能改变故事？'
  return {...blank(title),canvas:canvasOf({mode:'free',background:'0C2022',items:[
    {...label('n0',title,47,49,'title'),w:1160,bold:true},
    label('n3','山路能走人和驮畜，马车过不去。',502,24),
    {kind:'rect',id:'n8',x:64,y:575,w:1152,h:2,color:'436668'},
    {...label('n9','商队可以被困在山谷，药却按时送到。',605,36),font:'Songti SC'}
  ]})}
}
const footer=['summary','rule','typography','margin']
const get=(d,id,i=0)=>layout(d,i).items.find(e=>e.id===id)
test('自由画布仅由底部横线和唯一一句话识别结论，修复后原稿不变，重复检查无偏差',()=>{
  const original=deck(free()),before=structuredClone(original)
  const result=standardize(original)
  assert.deepEqual(original,before)
  assert.deepEqual(result.changed,[1]);assert.ok(result.issues.every(i=>i.fixable),JSON.stringify(result.issues))
  const rule=get(result.deck,'rect-canvas-n8'),summary=get(result.deck,'text-canvas-n9'),title=get(result.deck,'text-canvas-n0')
  assert.deepEqual([rule.y,rule.color],[626,'4A5F5E'])
  assert.deepEqual([summary.y,summary.h,summary.size,summary.font,summary.align],[651,36,28,'PingFang SC','center'])
  assert.deepEqual([title.w,title.y,title.size,title.font],[1152,40,52,'Songti SC'])
  assert.deepEqual(standardize(result.deck).issues,[])
  assert.equal(standardize(result.deck).deck,result.deck)
})
test('选页和分类不越界，单独挪动横线不能穿过结论',()=>{
  const original=deck(free(),free())
  const r=standardize(original,{pages:[2],categories:['summary']})
  assert.deepEqual(r.changed,[2]);assert.equal(r.deck.pages[0],original.pages[0])
  assert.equal(get(r.deck,'text-canvas-n9',1).size,36)
  assert.equal(get(r.deck,'rect-canvas-n8',1).y,575)
  const thenRule=standardize(r.deck,{categories:['rule']})
  assert.deepEqual(thenRule.changed,[2]);assert.equal(get(thenRule.deck,'rect-canvas-n8',1).y,626)
  assert.deepEqual(standardize(original,{categories:[]}).changed,[])
  const blocked=standardize(original,{categories:['rule']})
  assert.deepEqual(blocked.changed,[]);assert.equal(blocked.issues[0].fixable,false)
})
test('图解保留节点、连线、分组和原有手调，按项目设置覆盖结论位置和字体',()=>{
  const pages=['feedback','steps','sequence'].map(kind=>{
    const diagram={kind,title:'谁能过桥',subtitle:'玩法提案',summary:'请求通过后，世界状态改变。',nodes:[{id:'a',label:'请求'},{id:'b',label:'裁决'},{id:'c',label:'反馈'}]}
    if(kind==='sequence')diagram.edges=[{from:'a',to:'b',label:'尝试过桥'},{from:'b',to:'c',label:'返回结果'}]
    return {...blank(diagram.title),canvas:canvasOf({mode:'free',diagram}),adjustments:{'text-canvas-summary':{align:'left',y:652},'rect-canvas-rule':{x:66,w:1148},'text-canvas-label-a':{bold:false}}}
  })
  const d={...deck(...pages),design:{consistency:{summaryFont:'Helvetica',margin:70,summaryAlign:'right',summaryY:654}}}
  const r=standardize(d,{categories:footer})
  assert.deepEqual(r.changed,[1,2,3],JSON.stringify(r.issues))
  pages.forEach((page,i)=>{
    assert.equal(r.deck.pages[i].canvas,page.canvas)
    assert.equal(get(r.deck,'text-canvas-label-a',i).bold,false)
    const item=get(r.deck,'text-canvas-summary',i)
    assert.deepEqual([item.x,item.w,item.font,item.align,item.y],[70,1140,'Helvetica','right',654])
    assert.equal(get(r.deck,'rect-canvas-rule',i).x,70)
  })
  assert.deepEqual(standardize(r.deck,{categories:footer}).issues,[])
})
test('保护特殊版式、来源、页码、局部分隔线及已隐藏页面',()=>{
  const pages=[{...free(),layout:'cover'},{...free(),hidden:true},{...free(),course:{kind:'divider',images:[]}}]
  for(const change of [{role:'caption'},{role:'pageNumber'},{text:'来源：采访实录'},{text:'12 / 24'}]){
    const p=free();Object.assign(p.canvas.items[3],change);pages.push(p)
  }
  const partial=free();partial.canvas.items[2].w=520;pages.push(partial)
  const generic=free();generic.canvas.items[2].y=130;pages.push(generic)
  const unrelated=free();unrelated.canvas.items[3].y=651;pages.push(unrelated)
  const original=deck(...pages)
  assert.deepEqual(standardize(original,{categories:['summary','rule']}).issues,[])
  const template=deck({...blank('普通标题'),body:'主题内容',source:'来源：测试'})
  const result=standardize(template)
  assert.ok(result.issues.some(i=>i.category==='title'))
  const bottom=d=>layout(d,0).items.filter(i=>i.y>=637)
  assert.deepEqual(bottom(result.deck),bottom(template))
})
test('浅色项目使用浅色线条，十六进制大小写不触发重复修复',()=>{
  const p=free();p.canvas.background='FFFFFF'
  const r=standardize({...deck(p),design:{consistency:{lightRuleColor:'eff0ab'}}},{categories:footer})
  assert.equal(get(r.deck,'rect-canvas-n8').color.toUpperCase(),'EFF0AB')
  assert.deepEqual(standardize({...r.deck,design:{consistency:{lightRuleColor:'EFF0Ab'}}},{categories:footer}).issues,[])
})
test('锁定、分组、文字过长或与正文冲突时停止该区域修复',()=>{
  const locked=free(),grouped=free(),long=free(),tight=free(),collision=free()
  locked.canvas.items[3].locked=true;grouped.canvas.items[2].group='a';long.canvas.items[3].text='长'.repeat(44)
  tight.canvas.items[1].y=570
  collision.canvas.items.push(label('source','出处',667,16,'source'));collision.canvas.items[3].role='summary'
  const r=standardize(deck(locked,grouped,long,tight,collision),{categories:['summary','rule']})
  assert.deepEqual(r.changed,[]);assert.deepEqual([...new Set(r.issues.map(i=>i.number))],[1,2,3,4,5])
  assert.ok(r.issues.every(i=>!i.fixable))
})
