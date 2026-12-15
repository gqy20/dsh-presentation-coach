import test from 'node:test'
import assert from 'node:assert/strict'
import {zstdCompressSync} from 'node:zlib'
import {analyze} from '../scripts/session-usage.mjs'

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
