import test from 'node:test'
import assert from 'node:assert/strict'
import {loadScenario,validateScenario} from '../scripts/live-scenario.mjs'
import {averageRuns,compareRuns,legacyRuns,renderRun,renderSummary} from '../scripts/live-metrics.mjs'

const scenario=()=>({id:'seminar',version:1,steps:[
  {id:'create',prompt:'创建五页',expect:{saved:true,pages:5,notes:5}},
  {id:'batch',prompt:'改标题',expect:{title:{page:2,equals:'新标题'}}},
  {id:'export',prompt:'导出',expect:{export:{format:'pptx',slides:5}}}
]})

const run=(total=100,status='pass')=>({scenario:{id:'seminar',version:1,hash:'abc123'},build:{id:'e7d88c2',version:'0.4.1',dsh:'0.3.0-rc.2'},
  model:'deepseek-v4.1-flash',sessionHash:'hashed',status,durationSeconds:10,
  totals:{total,input:10,cache:90,output:5,requests:2,ppt:3,errors:0},cacheHitPercent:90,errorsByCode:{},turns:[],
  assertions:[{id:'create.pages',pass:true,actual:5}],artifacts:{pptxBytes:1024,slides:5,notes:5,screenshots:1}})

test('真实模型场景校验步骤、断言与导出格式',()=>{
  const valid=scenario()
  assert.equal(validateScenario(valid),valid)
  assert.throws(()=>validateScenario({...scenario(),steps:[scenario().steps[0],scenario().steps[0]]}),/id 重复/)
  assert.throws(()=>validateScenario({...scenario(),steps:[{id:'bad',prompt:'x',expect:{unknown:1}}]}),/未知断言/)
  assert.throws(()=>validateScenario({...scenario(),steps:[{id:'bad',prompt:'x',expect:{title:{equals:'x'}}}]}),/page/)
  assert.throws(()=>validateScenario({...scenario(),steps:[{id:'bad',prompt:'x',expect:{export:{format:'gif'}}}]}),/format/)
})

test('seminar 场景保留四轮原始指令并生成稳定指纹',()=>{
  const loaded=loadScenario('tests/live/scenarios/seminar.yaml')
  assert.equal(loaded.id,'seminar')
  assert.equal(loaded.steps.length,4)
  assert.match(loaded.steps[2].prompt,/未检出：[\s\S]*灭绝：/)
  assert.equal(loaded.steps[3].expect.export.format,'pptx')
  assert.match(loaded.hash,/^[a-f0-9]{12}$/)
  assert.equal(loadScenario('tests/live/scenarios/seminar.yaml').hash,loaded.hash)
})

test('汇总与基线对比使用平均值，保留缓存口径',()=>{
  const average=averageRuns([run(100),run(300)])
  assert.equal(average.totals.total,200)
  assert.equal(average.cacheHitPercent,90)
  assert.equal(average.passed,2)
  const comparison=compareRuns([run(200)],[run(100)])
  assert.equal(comparison.metrics.total.before,100)
  assert.equal(comparison.metrics.total.after,200)
  assert.equal(comparison.metrics.total.percent,100)
  assert.equal(compareRuns([run()]),null)
})

test('旧版 usage-3runs 数据可转换为基线',()=>{
  const legacy=legacyRuns([{seconds:[10,20],summary:{totals:{total:100,input:20,cache:80,requests:2},cacheHitPercent:80}}])
  assert.equal(legacy[0].durationSeconds,30)
  assert.equal(legacy[0].cacheHitPercent,80)
  assert.equal(legacy[0].status,'legacy')
})

test('单次报告包含用量、断言和产物，不暴露原始会话 ID',()=>{
  const report=renderRun(run())
  assert.match(report,/Token：100/)
  assert.match(report,/create\.pages/)
  assert.match(report,/幻灯片：5/)
  assert.doesNotMatch(report,/session-123/)
})

test('汇总报告列出每次结果和基线变化',()=>{
  const comparison=compareRuns([run(100),run(300)],[run(100)])
  const report=renderSummary([run(100),run(300)],comparison,{build:run().build,scenario:{id:'seminar',hash:'abc123'}})
  assert.match(report,/通过 2 次/)
  assert.match(report,/与基线对比/)
  assert.match(report,/total/)
})
