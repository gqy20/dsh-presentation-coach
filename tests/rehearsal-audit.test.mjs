import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const out=await build({entryPoints:['src/studio/rehearsal-audit.ts'],platform:'node',format:'esm',bundle:true,write:false})
const {rehearsalAudit}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'))
const slide=(id,seconds=30)=>({id:'private-'+id,title:'private-title',notes:'private-notes',seconds})
const original={pages:[slide('a'),slide('b'),slide('c')]}
const deck={pages:[slide('b'),slide('a',150),slide('new')]}
const line=(page,begin,end,extra)=>({page,begin,end,id:'private-line',text:'private-speech',...extra})
const report=(visits,lines=[])=>({title:'private-report',studio:{project:'private-project',version:'private-version',pages:original.pages.map(p=>p.id)},
  visits:visits.map(([page,at])=>({page,at})),lines})
const audit=(r,n=[2])=>rehearsalAudit(deck,'private-project',r,n,original)

test('按稳定片号映射重排后的页面，发言去重且不跨翻页，停留按已结束区间累计',()=>{
  const r=report([[1,0],[1,500],[2,30000],[1,40000],[3,60000]],
    [line(1,41000,67000),line(1,15000,38000),line(1,0,16000),line(2,30000,42000),line(3,61000,63000)])
  const snapshot=structuredClone(r),result=audit(r,[2,3,2,1])
  assert.deepEqual(result.pages,[
    {number:2,currentSeconds:150,plannedSeconds:30,changed:true,visits:2,dwellSeconds:50,speechSeconds:49,openQuestions:0,pendingChecks:0},
    {number:1,currentSeconds:30,plannedSeconds:30,changed:false,visits:1,dwellSeconds:10,speechSeconds:10,openQuestions:0,pendingChecks:0}
  ])
  assert.deepEqual(result.issues.map(i=>[i.page,i.code]),[[2,'LONG_SPEECH'],[2,'REVISITED']])
  assert.match(result.note,/已修改/);assert.deepEqual(r,snapshot)
  assert.doesNotMatch(JSON.stringify(result),/private/)
})
test('末页结束未知不猜停留时长，未提供试讲原版时不使用当前计划判断超时',()=>{
  const r={...report([[2,0],[1,6000]],[line(1,6000,250000)]),interrupted:true,portable:true}
  const result=rehearsalAudit(deck,'private-project',r,[2])
  assert.equal(result.available,true);assert.equal(result.pages[0].speechSeconds,244)
  assert.equal(result.pages[0].openEnd,true);assert.equal(result.pages[0].dwellSeconds,undefined)
  assert.equal(result.pages[0].plannedSeconds,undefined);assert.equal(result.pages[0].changed,undefined)
  assert.deepEqual(result.issues,[]);assert.match(result.note,/中断.*副本.*末次.*缺少试讲版本/)
})
test('停留超计划与发言分开，不把追问补答自动判为讲者已确认，不泄露核查材料',()=>{
  const r=report([[1,0],[2,55000]],[line(1,0,30000,{question:'private-q',replies:[{status:'answered',quote:'private-quote'}],
    checks:[{status:'unmatched'},{status:'supports',evidence:[{quote:'private-evidence'}]},{status:'partial'}]}),
    line(1,30000,31000,{question:'private-resolved',resolved:true}),line(2,56000,58000,{question:'private-other'})])
  const result=audit(r)
  assert.equal(result.pages[0].openQuestions,1);assert.equal(result.pages[0].pendingChecks,2)
  assert.deepEqual(result.issues.map(i=>i.code),['CHECK_EVIDENCE','OPEN_QUESTIONS','LONG_STAY'])
  assert.doesNotMatch(JSON.stringify(result),/private/)
})
test('显式核验结果为空时提醒补证，不把没有研读记录当成核验失败',()=>{
  const result=audit(report([[1,0]],[line(1,1000,2000,{checks:[]}),line(1,2000,3000)]))
  assert.deepEqual(result.issues.map(i=>i.code),['NO_EVIDENCE'])
  assert.equal(result.pages[0].pendingChecks,0)
})
test('异项目、未授权、片号冲突、新增页及无记录不返回试讲数据',()=>{
  const r=report([[2,0]],[line(2,0,60000)])
  for(const result of [audit(r),audit(r,[]),audit(r,[3]),audit(undefined),audit({...r,studio:undefined}),
    rehearsalAudit(deck,'another',r,[1],original),audit({...r,studio:{...r.studio,pages:['private-b','private-b']}},[1])]){
    assert.equal(result.available,false);assert.deepEqual(result.pages,[]);assert.deepEqual(result.issues,[])
  }
})
test('异常翻页时间不产生过长停留，坏时间与空转写不计入发言',()=>{
  const result=audit(report([[1,0],[2,81000],[1,12000]],[line(1,1000,500),line(1,-10,90000),line(1,0,50000,{text:''}),line(1,0,NaN)]))
  assert.match(result.note,/异常/);assert.equal(result.pages[0].dwellSeconds,undefined)
  assert.equal(result.pages[0].speechSeconds,undefined);assert.deepEqual(result.issues,[])
})
