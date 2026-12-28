import test from 'node:test'
import assert from 'node:assert/strict'
import {zstdCompressSync} from 'node:zlib'
import {analyze} from '../scripts/session-usage.mjs'
import {sessionAnalysis} from '../src/workspace/call-analysis.ts'

test('预览和批改修改字段完全一致才算重复输出，不计候选引用提交',()=>{
  const updates=[{number:3,title:'私有标题'}]
  const call=(action,payload)=>({type:'tool/call',data:{turn:3,name:'ppt_studio',arguments:JSON.stringify({action,payload:JSON.stringify(payload)})}})
  const result=sessionAnalysis([call('preview',{pages:[3,4],mode:'grid',updates}),call('batch',{updates}),call('batch',{commit:'私有候选'}),call('batch',{updates,extra:true})])
  assert.equal(result.previewReplays,1)
  assert.doesNotMatch(JSON.stringify(result),/私有/)
})

test('同一步按调用编号匹配并行预览，保留零时长，分开生成、调度、执行和整步等待',()=>{
  const event=(type,time,data={})=>({type,time,data:{turn:2,step:4,...data}})
  const args=JSON.stringify({action:'preview',payload:JSON.stringify({pages:[2,3,3],private:'保密'})})
  const rows=[event('step/start',100),event('assistant/message',300,{stream:[
    {type:'tool-call-chunks',index:2,id:'sensitiveA',time0:110},
    {type:'tool-call-chunks',index:3,id:'sensitiveB',time0:130},
    {type:'chunk',chunk:{type:'block-end',index:3},time:130},
    {type:'chunk',chunk:{type:'block-end',index:2},time:160},
  ]}),...['sensitiveA','sensitiveB'].map((callId,i)=>event('tool/call',300+10*i,{name:'ppt_studio',callId,arguments:args})),
    event('tool/result',330,{message:{toolCallId:'sensitiveB',content:[{text:'{"code":"SENSITIVE_DATA"}'}],isError:true}}),
    event('tool/result',380,{message:{toolCallId:'sensitiveA',content:[{text:'保密'}]}}),
    event('tool/call',390,{name:'bash',callId:'other',arguments:'保密'})]
  const result=sessionAnalysis(rows)
  assert.equal(result.tools.length,1)
  assert.deepEqual(result.generation,{count:2,totalMs:50,medianMs:25,p95Ms:50,maxMs:50})
  assert.equal(result.tools[0].repeated,1)
  assert.equal(result.tools[0].dispatch.totalMs,10)
  assert.equal(result.tools[0].execution.totalMs,100)
  assert.deepEqual(result.repeatedPreviews,[[2,2],[3,2]])
  const trace={at:new Date(379).toISOString(),tool:'preview',durationMs:25,traceId:'trace'}
  assert.equal(sessionAnalysis(rows,[trace]).matched.trace.executionMs,80)
  assert.deepEqual(sessionAnalysis(rows,[{...trace,at:new Date(325).toISOString(),durationMs:10}]).matched,{})
  assert.equal(result.slowExecution[0].stepMs,280)
  assert.equal(result.failures[0].error,'UNKNOWN')
  assert.doesNotMatch(JSON.stringify(result),/保密|sensitive|bash/i)
})

test('跨步不复用流式记录，缺失时间及倒序时间不记作零，显式重试和错误单独计数',()=>{
  const rows=[{type:'session',version:4,id:'demo'},
    {type:'assistant/message',data:{turn:2,step:3,stream:[{type:'tool-call-chunks',index:1,id:'id',time0:50},{type:'chunk',chunk:{type:'block-end',index:1},time:90}]}},
    {type:'tool/call',time:45,data:{turn:2,step:4,callId:'id',name:'ppt_studio',arguments:JSON.stringify({action:'batch',payload:'{"retry":true}'})}},
    {type:'tool/result',time:40,data:{turn:2,step:4,message:{toolCallId:'id',isError:true,content:[{text:'不返回这段原文'}]}}}]
  const report=analyze(zstdCompressSync(Buffer.from(rows.map(row=>JSON.stringify(row)).join('\n'))),'demo')
  assert.equal(report.timing.tools[0].retries,1)
  assert.equal(report.timing.execution.totalMs,null)
  assert.equal(report.timing.generation.count,0)
  assert.equal(report.totals.errors,1)
  assert.doesNotMatch(JSON.stringify(report),/不返回/)
})

test('建稿后仅统计同轮包含 PPT 调用的请求，多次调用不重复计费',()=>{
  for(const text of ['已在右栏新建并保存 2 页','{"state":"saved"}','{"state":"pending"}']){
    const rows=[{type:'session',version:4,id:'demo'}]
    const add=(type,data)=>rows.push({type,data:{turn:1,...data}})
    const message=turn=>add('assistant/message',{turn,usage:{inputTokens:10,outputTokens:5,totalTokens:15}})
    const tool=(turn,action)=>add('tool/call',{turn,callId:rows.length,name:'ppt_studio',arguments:JSON.stringify({action})})
    message(1);tool(1,'create');add('tool/result',{message:{toolCallId:2,content:[{text}]}})
    message(1);tool(1,'status');tool(1,'open');message(1);message(2);tool(2,'read')
    const {totals}=analyze(zstdCompressSync(Buffer.from(rows.map(row=>JSON.stringify(row)).join('\n'))),'demo')
    const saved=text.includes('pending')?0:1
    assert.equal(totals.createAttempts,1)
    assert.equal(totals.savedCreates,saved)
    assert.equal(totals.postCreateCalls,2*saved)
    assert.equal(totals.postCreateRequests,saved)
    assert.equal(totals.postCreateTokens,15*saved)
  }
})

test('跨压缩帧分析会话，区分缓存、重复提交、错误和成功，不输出原文',()=>{
  const id='test-session'
  const event=(type,data)=>({type,data:{turn:1,...data}})
  const call=callId=>event('tool/call',{callId,name:'ppt_studio',arguments:JSON.stringify({action:'batch',payload:'保密讲稿'})})
  const result=(toolCallId,text)=>event('tool/result',{message:{toolCallId,content:[{text}]}})
  const data=Buffer.from([{type:'session',version:4,id},event('request/header',{reason:'resume'}),
    event('assistant/message',{usage:{inputTokens:20,cacheReadTokens:80,outputTokens:5,totalTokens:105}}),
    call('first'),result('first','Error: REF_EXPIRED 保密讲稿'),call('second'),result('second','{"state":"saved"}'),
    event('assistant/message',{turn:2})].map(item=>JSON.stringify(item)).join('\n'))
  const split=data.indexOf('保密')+1
  const frames=Buffer.concat([zstdCompressSync(data.subarray(0,split)),zstdCompressSync(data.subarray(split))])
  const report=analyze(frames,id)
  assert.equal(report.cacheHitPercent,80)
  assert.equal(report.resumeInput,20)
  assert.equal(report.missingUsage,1)
  assert.equal(report.totals.total,105)
  assert.equal(report.totals.expired,1)
  assert.equal(report.totals.repeatedBatches,1)
  assert.equal(report.totals.savedBatches,1)
  assert.equal(report.pptErrorPercent,50)
  assert.deepEqual(report.errorsByCode,{REF_EXPIRED:1})
  assert.equal(report.failedTurnTokens,105)
  assert.equal(report.recoveryPercent,null)
  assert.doesNotMatch(JSON.stringify(report),/保密|test-session/)
  assert.throws(()=>analyze(frames,'other'))
  assert.throws(()=>analyze(frames.subarray(0,-3),id))
})

test('仅统计显式重提并已保存的批次，不重复累计错误轮次的 token',()=>{
  const rows=[{type:'session',version:4,id:'demo'},{type:'assistant/message',data:{turn:1,usage:{inputTokens:10,outputTokens:5,totalTokens:15}}}]
  for(const [callId,text] of ['Error: {"code":"INVALID_JSON"}','{"code":"BATCH_VALIDATION_FAILED"}','{"state":"saved"}'].entries()){
    rows.push({type:'tool/call',data:{turn:1,callId,name:'ppt_studio',arguments:JSON.stringify({action:'batch',payload:JSON.stringify({retry:callId>0})})}},
      {type:'tool/result',data:{turn:1,message:{toolCallId:callId,content:[{text}]}}})
  }
  const report=analyze(zstdCompressSync(Buffer.from(rows.map(row=>JSON.stringify(row)).join('\n'))),'demo')
  assert.equal(report.failedTurnTokens,15)
  assert.equal(report.recoveryPercent,50)
  assert.deepEqual(report.errorsByCode,{INVALID_JSON:1,BATCH_VALIDATION_FAILED:1})
})
