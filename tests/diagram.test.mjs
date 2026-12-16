import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import JSZip from 'jszip'
import {renderPptx} from '../workspace-assets/studio.js'
const bundle=await build({stdin:{contents:"export * from './src/studio/diagram-auto'; export * from './src/studio/layout';export * from './src/studio/model'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false})
const api={exports:{}}
import {createRequire} from 'node:module'
Function('module','require',bundle.outputFiles[0].text)(api,createRequire(import.meta.url))
const {layout,arrangeGraphs,markdown,parseMarkdown}=api.exports
const spec={columns:[[{id:'a',label:'输入'}],[{id:'b',label:'验证一'},{id:'c',label:'验证二'}]],edges:[['a','b'],['a','c']],curve:true}
function draft(data){
  return {theme:'academic',name:'验证',design:{defense:{prefix:'part'}},pages:[{id:'test',layout:'course',title:'技术路线',notes:'',body:JSON.stringify(data),seconds:50,source:'',course:{kind:'defense-roadmap',images:[]}}]}
}
test('流程节点及贝塞尔连线以原生形状导出，源稿往返不丢内容',async()=>{
 const deck=draft(spec)
 assert.deepEqual(JSON.parse(parseMarkdown(markdown(deck)).pages[0].body),spec)
 const sheet=layout(deck,0)
 assert.deepEqual(sheet.errors,[])
 const zip=await JSZip.loadAsync(await renderPptx(deck,[sheet]))
 const xml=await zip.file('ppt/slides/slide1.xml').async('string')
 assert.match(xml,/验证二/)
 assert.equal(xml.match(/<a:cubicBezTo>/g)?.length,2)
 assert.doesNotMatch(xml,/<p:pic>/)
})
test('重复节点和无效连线不能静默导出',()=>{
 for(const data of [{...spec,edges:[['a','x']]},{...spec,edges:[['c','a']]},{columns:[spec.columns[0],spec.columns[0]]}]){
  assert.ok(layout(draft(data),0).errors.length)
 }
})
test('ELK 在请求自动排序时保留节点和关系，结果持久化',async()=>{
 const deck=draft({...spec,auto:true})
 await arrangeGraphs(deck.pages)
 const after=JSON.parse(deck.pages[0].body)
 assert.deepEqual(after.edges,spec.edges)
 assert.equal(after.auto,undefined)
 assert.deepEqual(after.columns.flat().map(n=>n.id).sort(),['a','b','c'])
})

test('树状路线图保留子项、起点与汇合结论，分支连线连接标题和汇合线',()=>{
 const tree={tree:true,lead:'样品采集',summary:'数据汇总',columns:[
   [{id:'a',label:'组装',details:['组装','注释']}],[{id:'b',label:'变异',details:['检测']}]
 ]}
 const deck=draft(tree)
 const sheet=layout(deck,0)
 assert.deepEqual(sheet.errors,[])
 assert.deepEqual(sheet.items.filter(n=>n.role==='body').map(n=>n.value),['组装','注释','检测','数据汇总'])
 assert.ok(sheet.items.filter(n=>n.role==='body').every(n=>n.size*.75===20))
 const visual=items=>items.map(({id,origin,...node})=>node)
 assert.deepEqual(visual(layout(draft({...tree,tree:undefined}),0).items),visual(sheet.items))
 assert.equal(sheet.items.filter(n=>n.stroke==='A9CBBF').length,3)
 assert.ok(!layout(draft({...tree,tree:false}),0).items.some(n=>n.stroke==='A9CBBF'))
 assert.ok(layout(draft({...tree,tree:'true'}),0).errors.length)
 const trunks=sheet.items.filter(n=>n.kind==='rect'&&n.w===2&&n.h>100)
 assert.equal(trunks.length,2)
 assert.equal(trunks[0].y+trunks[0].h,trunks[1].y+trunks[1].h)
 assert.ok(layout(draft({...tree,summary:''}),0).errors.length)
})
