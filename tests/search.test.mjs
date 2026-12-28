import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const bundle=await build({stdin:{contents:`export * from './src/studio/editor-ops';export {canvasOf} from './src/studio/canvas'`,resolveDir:process.cwd()},platform:'node',format:'esm',bundle:true,write:false})
const {search,replaceText,canvasOf}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const page={id:'p1',layout:'points',title:'从《楚门的世界》聊聊 AI 游戏',body:'隐藏的楚门',notes:'',source:'',seconds:60}
const text=(id,text,y=20)=>({kind:'text',id,x:20,y,w:850,h:70,text,size:26,color:'FFFFFF'})
const canvas=canvasOf({mode:'free',items:[text('title',page.title),text('hero','楚门和楚门_AI',140),{...text('lock','楚门',240),locked:true}]})
const doc={theme:'jade',name:'查找',pages:[{...page,canvas},{...page,id:'p2',title:'例子',body:'',notes:'楚门',hidden:true}]}

test('先搜到封面画布，排除被遮挡模板，保留讲稿及备用页位置',()=>{
  const hits=search(doc,'楚门','all')
  assert.deepEqual(hits.map(h=>[h.number,h.field,h.elementId,h.at]),[
    [1,'canvas','text-canvas-title',2],[1,'canvas','text-canvas-hero',0],[1,'canvas','text-canvas-hero',3],
    [1,'canvas','text-canvas-lock',0],[2,'notes',undefined,0]])
  assert.equal(search(doc,'楚门','title').length,1)
  assert.equal(search(doc,'楚门','body').length,0)
  assert.equal(search(doc,'楚门_ai','canvas').length,1)
  assert.equal(search(doc,'楚门_ai','canvas',true).length,0)
  assert.equal(search(doc,'楚门','all',false,'p2').length,1)
})
test('批量替换只改可写文本，保留图层和旧稿，拒绝越界、空白和过期命中',()=>{
  const hits=search(doc,'楚门','all')
  assert.throws(()=>replaceText(doc,hits,'甲'),/只读/)
  const pages=replaceText(doc,hits.filter(h=>!h.readOnly),'甲')
  assert.deepEqual(pages[0].canvas.items.map(item=>item.text),['从《甲的世界》聊聊 AI 游戏','甲和甲_AI','楚门'])
  assert.equal(pages[1].notes,'甲')
  assert.equal(doc.pages[0].canvas.items[1].text,'楚门和楚门_AI')
  assert.equal(pages[0].body,page.body)
  assert.throws(()=>replaceText({...doc,pages},[hits[0]],'甲'),/变化/)
  assert.throws(()=>replaceText(doc,[hits[0]],'甲'.repeat(4000)))
  assert.throws(()=>replaceText(doc,search(doc,page.title,'all'),''),/不能为空/)
})
test('叠加画布保留模板命中和定位，联动图解只读',()=>{
  const diagram=canvasOf({mode:'free',mermaid:'flowchart LR\nA[楚门] --> B[记录]'})
  const deck={...doc,pages:[{...page,canvas:{...canvas,mode:'overlay'}},{...page,id:'p2',canvas:diagram}]}
  const hits=search(deck,'楚门','all')
  assert.equal(hits[0].field,'title')
  assert.ok(hits[0].elementId)
  assert.equal(hits.length,7)
  assert.equal(hits.at(-1).field,'diagram')
  assert.match(hits.at(-1).elementId,/^text-canvas-/)
  assert.throws(()=>replaceText(deck,[hits.at(-1)],'甲'),/只读/)
})
test('表格、图表及透视结果按渲染内容只读查找，跳过源数据重复项',()=>{
  const pages=['table','chart','pivot'].map(kind=>({...page,id:kind,title:'数据',layout:'course',course:{kind,images:[]},
    body:'|角色|得分|\n|---|---|\n|楚门|21|\n|其他|30|',...(kind==='pivot'&&{pivot:{rows:'角色',value:'得分',agg:'sum',totals:true}})}))
  const deck={...doc,pages}
  const hits=search(deck,'楚门','all')
  assert.deepEqual(hits.map(hit=>hit.field),['table','chart','table'])
  assert.ok(hits.every(hit=>hit.elementId&&hit.readOnly))
  assert.equal(search(deck,'51','table')[0].number,3)
  assert.equal(search(deck,'楚门','body').length,0)
  assert.throws(()=>replaceText(deck,hits,'甲'),/只读/)
})
