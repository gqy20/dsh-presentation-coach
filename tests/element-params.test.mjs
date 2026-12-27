import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import JSZip from 'jszip'
import {renderPptx} from '../workspace-assets/studio.js'
const {outputFiles}=await build({stdin:{contents:['batch','layout','model','elements','project-files'].map(name=>`export * from './src/studio/${name}'`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {createDeck,applyBatch,layout,parseBackup,markdown,parseMarkdown,describe}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const make=canvas=>createDeck({pages:[{title:'桥断了，谁还能改变故事？',canvas:{mode:'free',background:'0C2022',...canvas}}]})
const free=()=>make({items:[
  {id:'n8',kind:'rect',x:64,y:575,w:1152,h:2,color:'436668'},
  {id:'n9',kind:'text',role:'body',text:'商队可以被困在山谷，药却按时送到。',x:64,y:605,w:1152,h:48,size:36,color:'FCFBF1',font:'Songti SC'}
]})
const change=(deck,...elements)=>applyBatch(deck,{updates:[{number:1,elements}]},{scope:'page',numbers:[1]}).deck
const item=(deck,id)=>layout(deck,0).items.find(i=>i.id===id)
const rule='rect-canvas-n8',summary='text-canvas-n9'
test('原第 7 页局部请求可改线条和结论，不替换原画布，导出保留对齐和字体',async()=>{
  const before=free()
  const first=change(before,{id:rule,y:626,color:'4A5F5E'},{id:summary,y:651,h:36,size:28,align:'center'})
  const next=change(first,{id:summary,font:'PingFang SC'})
  assert.deepEqual(next.pages[0].canvas,before.pages[0].canvas)
  assert.equal(item(before,rule).y,575)
  for(const deck of [next,parseBackup(JSON.stringify(next)),parseMarkdown(markdown(next))]){
    assert.deepEqual(layout(deck,0).errors,[])
    assert.equal(item(deck,rule).y,626);assert.equal(item(deck,rule).color,'4A5F5E')
    const node=item(deck,summary)
    assert.deepEqual([node.y,node.h,node.size,node.font,describe(node).align],[651,36,28,'PingFang SC','center'])
  }
  const zip=await JSZip.loadAsync(await renderPptx(next,[layout(next,0)]))
  const xml=await zip.file('ppt/slides/slide1.xml').async('string')
  assert.match(xml,/algn="ctr"/);assert.match(xml,/typeface="PingFang SC"/);assert.match(xml,/4A5F5E/)
  const reset=change(next,{id:summary,reset:true})
  assert.equal(item(reset,summary).font,'Songti SC');assert.equal(describe(item(reset,summary)).align,'left')
})
test('图解标题、分隔线和结论可独立定位，修改语义后联动关系保留',()=>{
  const original=make({diagram:{kind:'steps',title:'标题',subtitle:'副标题',summary:'最初结论',nodes:[{id:'a',label:'输入'},{id:'b',label:'处理'},{id:'c',label:'输出'}]}})
  const next=change(original,{id:'title',x:65},{id:'subtitle',y:118},{id:'rule',x:64,y:625,w:1152,h:2,color:'4A5F5E'},
    {role:'summary',x:64,y:651,w:1152,h:36,align:'right',font:'宋体'})
  const revised=change(next,{id:'summary',replace:'更新结论'})
  const reopened=parseBackup(JSON.stringify(revised))
  assert.deepEqual(reopened.pages[0].canvas.diagram,{...original.pages[0].canvas.diagram,summary:'更新结论'})
  assert.equal(item(reopened,'text-canvas-title').x,65);assert.equal(item(reopened,'text-canvas-subtitle').y,118)
  assert.equal(item(reopened,'rect-canvas-rule').y,625)
  const id='text-canvas-summary'
  assert.equal(item(reopened,id).align,'right');assert.equal(item(reopened,id).font,'宋体')
  assert.equal(item(change(reopened,{id,align:'left'}),id).align,undefined)
  assert.throws(()=>change(next,{id:'node-a',w:300}),/图解自动计算尺寸/)
})
test('无效字段、类型、范围或错误目标均指出具体元素字段',()=>{
  for(const [id,field,value,reason] of [[summary,'alignment','center',/未知字段/],[summary,'align','middle',/left、center 或 right/],
    [summary,'font',12,/字体名/],[summary,'font','A;B',/字体名/],[summary,'size',300,/8–180/],[summary,'bold',1,/布尔值/],
    [rule,'color','#aaaaaa',/六位/],[rule,'font','宋体',/仅支持文字/],[rule,'align','center',/仅支持文字/]]){
    assert.throws(()=>change(free(),{id,[field]:value}),error=>{
      const issue=error.report().issues[0]
      assert.equal(issue.field,`elements[0].${field}`);assert.equal(issue.code,'INVALID_ELEMENT_FIELD');assert.match(issue.message,reason);return true
    })
  }
})
