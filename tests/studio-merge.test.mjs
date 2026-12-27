import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const {outputFiles}=await build({entryPoints:['src/studio/studio-merge.ts'],bundle:true,platform:'node',format:'esm',write:false})
const {canRebase}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const start=()=>({project:'p',revision:'v1',autoApply:'choice',scope:'all',name:'课件',theme:'jade',footer:'none',design:{numbering:false},
  total:2,index:0,pageId:'p1',snapshots:[1,2].map(number=>({number,pageId:'p'+number,section:'1.'+number,title:'同名',body:'正文',notes:'原讲稿',seconds:22,source:'',layout:'points',hasPicture:false,visualRevision:'old'}))})
const changed=(fn)=>{const s=start();s.revision='v2';fn(s,s.snapshots[0]);return s}
const update=(fields,number=1)=>({updates:[{number,...fields}]})
const canvas=update({canvas:{mode:'free',items:[{kind:'text',text:'新标题'}]}})
const notes=update({notes:'新版'})
test('允许其他页手改和翻页，任一更新冲突则整批拒绝',()=>{
  const after=changed(s=>{s.snapshots[1].title='手改';s.index=1;s.pageId='p2'})
  assert.ok(canRebase(start(),after,canvas))
  assert.ok(canRebase(start(),after,update({textSize:36})))
  assert.ok(!canRebase(start(),after,{updates:[...canvas.updates,{number:2,title:'改题'}]}))
})
test('同页允许讲稿、时长与画布独立修改，不覆盖手调或样式',()=>{
  const handNotes=changed((_,p)=>{p.notes='手改'})
  assert.ok(canRebase(start(),handNotes,canvas))
  assert.ok(canRebase(start(),handNotes,update({seconds:44})))
  assert.ok(!canRebase(start(),handNotes,notes))
  assert.ok(!canRebase(start(),changed((_,p)=>{p.seconds=43}),update({seconds:44})))
  for(const patch of [{visualRevision:'new'},{canvas:{mode:'free'}},{body:'改过'},{textColor:'00ABCD'},{hasPicture:true},{animations:[]},{course:{kind:'flow'}}]){
    const after=changed((_,p)=>Object.assign(p,patch))
    assert.ok(canRebase(start(),after,notes))
    assert.ok(!canRebase(start(),after,canvas))
    assert.ok(!canRebase(start(),after,update({textSize:30})))
  }
})
test('缺少隐藏状态指纹仍须核对原讲稿，缺少页面编号拒绝合并',()=>{
  const a=start(),b=changed(()=>{})
  delete a.snapshots[0].visualRevision;delete b.snapshots[0].visualRevision
  assert.ok(!canRebase(a,b,canvas));assert.ok(canRebase(a,b,notes))
  b.snapshots[0].notes='用户讲稿';assert.ok(!canRebase(a,b,notes))
  delete a.snapshots[1].pageId;delete b.snapshots[1].pageId
  assert.ok(!canRebase(a,b,update({seconds:30})))
})
test('项目、只读、授权范围、同名页面顺序、全局设计和候选变化拒绝合并',()=>{
  for(const patch of [{project:'q'},{scope:'selected'},{autoApply:undefined},{readOnly:true},{name:'其他'},{total:3},{footer:'page'},{theme:'light'},{design:{numbering:true}},{candidate:[{}]}])assert.ok(!canRebase(start(),{...start(),...patch},notes))
  assert.ok(!canRebase(start(),changed(s=>{s.pageId='p2';s.snapshots[0].pageId='p2';s.snapshots[1].pageId='p1'}),notes))
  assert.ok(!canRebase(start(),changed((_,p)=>{p.section='1.4'}),notes))
  const a=start();a.scope='selected';a.snapshots.pop()
  assert.ok(canRebase(a,structuredClone(a),notes));assert.ok(!canRebase(a,a,update({notes:'跨页'},2)))
})
test('结构变更和媒体依赖不重放，单页必须匹配原页位置及身份',()=>{
  const a={...start(),scope:'page',page:start().snapshots[0],snapshots:undefined,visualRevision:'a'}
  const b={...a,page:{...a.page,notes:'手改'},revision:'v2'}
  assert.ok(canRebase(a,b,canvas));assert.ok(!canRebase(a,b,notes))
  assert.ok(!canRebase(a,{...b,pageId:'new'},canvas));assert.ok(!canRebase(a,{...b,index:1},canvas))
  for(const batch of [{...canvas,insert:[]},{...canvas,delete:[2]},{...canvas,order:[2,1]},{...canvas,directory:'assets'},{...canvas,design:{}},update({clip:null}),update({imageFrom:2}),update({images:[]}),update({canvas:{items:[{kind:'image',ref:'a'}]}}),update({canvas:{recipe:{kind:'cover',image:'a'}}}),{updates:[...canvas.updates,...canvas.updates]}])assert.ok(!canRebase(a,b,batch))
})
