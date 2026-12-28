import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import JSZip from 'jszip'
import {renderPptx} from '../workspace-assets/studio.js'
const {outputFiles}=await build({stdin:{contents:['model','editor-ops','sections','batch'].map(name=>`export * from './src/studio/${name}'`).join('\n'),resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'})
const {blank,numbers,continuation,changePage,batchPages,parseBackup,parseMarkdown,markdown,updateSection,sectionRanges,moveSection,mergeSection,preserveSections,applyBatch,createDeck}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const pages=['背景','数据','研究','方法','结果'].map((title,i)=>({...blank(title),body:'正文',notes:'稿'+i}))
const deck={name:'示例',theme:'jade',pages:pages.map((p,i)=>[0,2].includes(i)?updateSection(p,{sectionName:p.title}):p)}
const all={scope:'all',numbers:[1,2,3,4,5]}
const names=d=>sectionRanges(d).map(r=>[r.name,r.end-r.start])
test('PPTX 原生分节保留同名分组、特殊字符和每节页数',async()=>{
  const pages=deck.pages.map(p=>p.sectionName?{...p,sectionName:'A & B'}:p)
  const zip=await JSZip.loadAsync(await renderPptx({...deck,pages}))
  const xml=await zip.file('ppt/presentation.xml').async('string')
  const groups=[...xml.matchAll(/<p14:section name="([^"]+)"[^>]*>(.*?)<\/p14:section>/gs)]
  assert.deepEqual(groups.map(([,title,group])=>[title,group.match(/<p14:sldId /g)?.length]),[['A &amp; B',2],['A &amp; B (2)',3]])
})
test('保存、导入和复制保留节边界，副本沿用原节号',()=>{
  for(const d of [deck,parseBackup(JSON.stringify(deck)),parseMarkdown(markdown(deck))]){
    assert.deepEqual(names(d),[['背景',2],['研究',3]])
    assert.deepEqual(numbers(d),['1.1','1.2','2.1','2.2','2.3'])
  }
  const copy=continuation(deck.pages[2],true)
  assert.equal(copy.sectionName,undefined)
  const more=changePage(deck,deck.pages[2],[deck.pages[2],copy])
  assert.deepEqual(numbers(more),['1.1','1.2','2.1','2.1','2.2','2.3'])
  for(const sectionName of ['','\n','abc\nde','a'.repeat(65),4])assert.throws(()=>updateSection(pages[0],{sectionName}),/节名/)
})
test('整节换序保留成员、片号、媒体和讲稿，取消后恢复原编号',()=>{
  const d={...deck,pages:deck.pages.map((p,i)=>({...p,clip:`video${i}.mp4`,picture:{data:`img${i}`,ratio:1}}))}
  const next={...d,pages:moveSection(d,0,1)}
  assert.deepEqual(names(next),[['研究',3],['背景',2]])
  assert.deepEqual(numbers(next),['1.1','1.2','1.3','2.1','2.2'])
  assert.deepEqual(moveSection(next,1,0),d.pages)
  assert.deepEqual(numbers(d),['1.1','1.2','2.1','2.2','2.3'])
})
test('删除、移动节首页会移交节名，删除整节不会移交给其他节',()=>{
  const d=changePage(deck,deck.pages[2],[])
  assert.deepEqual(names(d),[['背景',2],['研究',2]])
  assert.equal(d.pages[2].id,deck.pages[3].id)
  const reordered=batchPages(deck,[deck.pages[2].id],'move',deck.pages[1].id)
  assert.deepEqual(names(reordered),[['背景',3],['研究',2]])
  assert.deepEqual(numbers(reordered),['1.1','1.2','1.3','2.1','2.2'])
  assert.deepEqual(names(batchPages(deck,deck.pages.slice(2).map(p=>p.id),'delete')),[['背景',2]])
  const copies=[continuation(deck.pages[2],true),continuation(deck.pages[2],true)]
  const withCopies=changePage(deck,deck.pages[2],[deck.pages[2],...copies])
  const after=changePage(withCopies,deck.pages[2],[])
  assert.deepEqual(numbers(parseMarkdown(markdown(after))),['1.1','1.2','2.1','2.1','2.2','2.3'])
})
test('固定编号可单独调整和解除，整稿重编可修复旧稿重复编号',()=>{
  const old={...deck,pages:pages.map((p,i)=>({...p,section:['1.1','1.2','5.3','5.4','5.3'][i]}))}
  assert.deepEqual(numbers({...old,pages:mergeSection(old,1)}),['1.1','1.2','1.3','1.4','1.5'])
  const next=applyBatch(old,{updates:[{number:5,section:'5.5'}]},all).deck
  assert.equal(next.pages[4].id,old.pages[4].id)
  assert.equal(next.pages[4].section,'5.5')
  const auto=applyBatch(next,{updates:[{number:5,section:null}]},all).deck
  assert.equal(auto.pages[4].section,undefined)
  assert.equal(numbers(auto)[4],'5.5')
  const regenerated=applyBatch(old,{renumber:true},all).deck
  assert.deepEqual(numbers(regenerated),['1.1','1.2','2.1','2.2','2.3'])
  assert.equal(preserveSections(next,next.pages)[4].section,'5.5')
  assert.throws(()=>applyBatch(old,{updates:[{number:5,section:'2.1'}]},{scope:'selected',numbers:[5]}),/授权/)
  assert.throws(()=>applyBatch(old,{updates:[{number:5,section:'3'}]},all),/节号/)
})
test('批量插入和节命名跟随片号，原顺序不受影响',()=>{
  const d=createDeck({pages:[{title:'A',sectionName:'开头'},{title:'B'},{title:'C',sectionName:'小结'}].map(p=>({...p,body:'正文'}))})
  assert.deepEqual(names(d),[['开头',2],['小结',1]])
  const next=applyBatch(d,{insert:[{after:1,title:'D',body:'正文'}],updates:[{number:3,sectionName:'结束'}]},{scope:'all',numbers:[1,2,3]}).deck
  assert.deepEqual(names(next),[['开头',3],['结束',1]])
  assert.deepEqual(numbers(next),['1.1','1.2','1.3','2.1'])
})
