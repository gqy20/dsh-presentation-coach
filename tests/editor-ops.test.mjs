import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const bundle=await build({entryPoints:['src/studio/editor-ops.ts'],platform:'node',bundle:true,format:'esm',write:false})
const {batchPages,search,replaceText,shortcut,insertImages}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const deck={name:'测试',theme:'jade',pages:['a','b','c','d'].map(id=>({id,title:id,body:'正文',layout:'points',source:'',notes:'',seconds:60}))}
test('批量排序保持原文顺序和片号，复制创建独立片号，不修改旧稿',()=>{
  const moved=batchPages(deck,['d','b'],'move','a')
  assert.deepEqual(moved.pages.map(p=>p.id),['b','d','a','c'])
  const copies=batchPages(deck,['a','b'],'copy')
  assert.equal(copies.pages.length,6)
  assert.equal(new Set(copies.pages.map(p=>p.id)).size,6)
  assert.deepEqual(copies.pages.map(p=>p.title),['a','b','a','b','c','d'])
  assert.equal(copies.active,copies.pages[2].id)
  assert.equal(batchPages(deck,['b','d'],'delete').active,'c')
  assert.throws(()=>batchPages(deck,['z'],'move'))
  assert.throws(()=>batchPages(deck,['a'],'move','a'))
  assert.deepEqual(deck.pages.map(p=>p.id),['a','b','c','d'])
})
test('保留正式页和 100 页上限',()=>{
  const hidden=batchPages(deck,['a','b','c'],'hide')
  for(const op of ['hide','delete'])assert.throws(()=>batchPages(hidden,['d'],op),/未隐藏/)
  assert.equal(batchPages(hidden,['a'],'show').pages[0].hidden,false)
  assert.throws(()=>batchPages({pages:Array.from({length:100},(_,i)=>({...deck.pages[0],id:String(i)}))},['1'],'copy'),/100/)
})
test('查找替换按字面匹配，支持范围、大小写、单处和备用页，保护格式与链接',()=>{
  const body='**Ab** ab ![ab](assets/ab.png) [ab](https://ab) $ab$ `ab` <!-- ab -->'
  const doc={pages:[{...deck.pages[0],title:'1.1 Ab',body,notes:'AB',source:'ab'}, {...deck.pages[1],body:'Ab',hidden:true}]}
  assert.equal(search(doc,'Ab','all').length,7)
  assert.equal(search(doc,'Ab','body',true,'a').length,1)
  assert.equal(search(doc,'1.1','title').length,0)
  const hits=search(doc,'Ab','body')
  const pages=replaceText(doc,hits,'$&')
  assert.equal(pages[0].body,'**$&** $& ![ab](assets/ab.png) [$&](https://ab) $ab$ `ab` <!-- ab -->')
  assert.equal(pages[1].body,'$&')
  assert.equal(replaceText(doc,[hits[1]],'')[0].body,body.replace(' ab ','  '))
  assert.equal(doc.pages[0].body,body)
  assert.throws(()=>replaceText(doc,search(doc,'ab','title'),'x'.repeat(161)))
  assert.equal(search(doc,'.*','all').length,0)
})
test('粘贴和拖放保留已有内容，多图按顺序插入，可复用空页',()=>{
  const a={data:'A',ratio:1},b={data:'B',ratio:2}
  const {pages}=insertImages(deck,0,[a,b],['图1.png','图2.gif'])
  assert.deepEqual(pages.slice(0,4).map(p=>p.title),['a','图1','图2','b'])
  const empty={pages:[{...deck.pages[0],body:''}]}
  const first=insertImages(empty,0,[a],['a.png'])
  assert.equal(first.pages.length,1)
  assert.equal(first.active,'a')
  assert.equal(insertImages(first,0,[b],['b.png']).pages[0].picture,a)
  assert.equal(empty.pages[0].picture,undefined)
})
test('快捷键支持 Ctrl 与 Command，不抢占文字编辑和输入法',()=>{
  for(const mod of ['ctrlKey','metaKey']){
    const key=(key,extra={},typing=false)=>shortcut({key,[mod]:true,...extra},typing)
    assert.equal(key('d'),'copy')
    assert.equal(key('Z',{shiftKey:true}),'redo')
    assert.equal(key('s',{},true),'save')
    assert.equal(key('f'),'search')
    assert.equal(key('Enter'),'add')
    for(const k of ['z','d','Enter','v'])assert.equal(key(k,{},true),undefined)
    assert.equal(key('s',{isComposing:true}),undefined)
    assert.equal(key('s',{defaultPrevented:true}),undefined)
  }
})
