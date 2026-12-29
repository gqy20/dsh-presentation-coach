import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const result=await build({entryPoints:['src/studio/story-audit.ts'],bundle:true,format:'esm',platform:'node',write:false})
const {storyAudit}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const page=(title,extra={})=>({title,id:'private-'+title,notes:'private-notes',layout:'points',...extra})
const text={kind:'text',role:'body',x:70,y:140,w:1140,h:40,size:32,bold:false,color:'000000'}
const sample=(lines=2,chars=4)=>({items:Array.from({length:lines},(_,i)=>({...text,id:`private-${i}`,value:'文'.repeat(chars),y:120+i*44})),findings:[]})
const audit=(pages,sheets=pages.map(()=>sample()),numbers=pages.map((_,i)=>i+1))=>storyAudit({pages},sheets,numbers)
const codes=rows=>rows.map(r=>r.code)

test('按放映顺序串联标题与节名，隐藏页不参与开场、收束与相邻重复判断',()=>{
  const secret=page('private-hidden',{hidden:true})
  const r=audit([secret,page('为什么'),secret,page('为什么'),page('行动',{sectionName:'方案'}),secret])
  assert.equal(r.scope,'full');assert.deepEqual(r.hidden,[1,3,6])
  assert.deepEqual(r.pages.map(p=>p.number),[2,4,5]);assert.equal(r.pages[2].sectionName,'方案')
  assert.equal(r.pages[2].section,'2.1');assert.deepEqual(r.issues,[])
  assert.deepEqual(r.checks.map(c=>[c.code,c.page]),[['OPENING',2],['TRANSITION',5],['CLOSING',5]])
  assert.doesNotMatch(JSON.stringify(r),/private/)
  for(const pages of [[secret],[page('单页')],[secret,page('单页')]])assert.deepEqual(audit(pages).checks,[])
})
test('部分授权按原页码排序，不读取缺口，不把局部当开场或结尾，错误映射直接拒绝',()=>{
  const pages=[page('一'),page('重复'),page('无权'),page('重复')]
  Object.defineProperty(pages,2,{get(){throw Error('读取越权')}})
  const r=audit(pages,[sample(),sample(),sample(6,30)],[4,1,2])
  assert.equal(r.scope,'partial');assert.deepEqual(r.pages.map(p=>p.number),[1,2,4])
  assert.deepEqual(r.checks,[]);assert.deepEqual(r.issues,[])
  for(const nums of [[0],[5],[1,1],[1.5]])assert.throws(()=>audit(pages,nums.map(()=>sample()),nums))
  assert.throws(()=>audit(pages,[],[1]))
})
test('自由画布用实际标题，缺角色标注为大纲，重复标题按连续段提醒一次，续页免报',()=>{
  const canvas={mode:'free'},title={...text,role:'title',value:'内容变化'}
  const sheets=[{items:[title],findings:[]},sample(),sample(),sample()]
  const r=audit([page('private-outline',{canvas}),page('内容变化'),page('内容变化'),page('内容变化',{canvas})],sheets)
  assert.equal(r.pages[0].title,'内容变化');assert.ok(r.pages[3].outlineOnly)
  assert.deepEqual(r.issues.filter(i=>i.code==='REPEATED_TITLE').map(i=>i.page),[2])
  assert.doesNotMatch(JSON.stringify(r),/private/)
  for(const extra of [{group:'private-分步'},{section:'1.1'}]){
    const grouped=Array.from({length:3},()=>page('分步',extra))
    assert.deepEqual(audit(grouped).issues,[])
  }
})
test('复用实际字形覆盖及节奏，不重复报告密集峰值，保留有意相似的提示',()=>{
  const pages=['提出问题','展示证据','回到结论'].map(t=>page(t))
  assert.deepEqual(codes(audit(pages,[sample(),sample(6,30),sample()]).issues),['DENSITY_SPIKE'])
  assert.deepEqual(codes(audit(pages,[sample(),sample(11,30),sample()]).issues),['DENSE_TEXT'])
  const r=audit(pages)
  assert.deepEqual(codes(r.issues),['REPEATED_LAYOUT']);assert.match(r.issues[0].message,/保留刻意/)
})
test('百页只返回有限建议，标题截断前比较完整内容，不输出正文或素材',()=>{
  const pages=Array.from({length:100},(_,i)=>page('标题'.repeat(100)+i,{body:'private-body',picture:{data:'private-img'}}))
  const r=audit(pages)
  assert.equal(r.pages.length,100);assert.ok(r.pages.every(p=>p.title.endsWith('…')))
  assert.equal(r.issues.length,40);assert.ok(r.truncated);assert.equal(r.totalIssues,101)
  assert.ok(codes(r.issues).includes('LONG_TITLE'));assert.ok(!codes(r.issues).includes('REPEATED_TITLE'))
  assert.doesNotMatch(JSON.stringify(r),/private/);assert.ok(JSON.stringify(r).length<16000)
})
