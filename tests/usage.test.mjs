import {test} from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {access,readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {homedir,tmpdir} from 'node:os'
import {join} from 'node:path'
const bundle=await build({entryPoints:['src/workspace/usage.ts'],bundle:true,format:'esm',platform:'node',write:false})
const {readUsage,usageFromTimeline,sessionUsage}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'))

test('构建比较只汇总同项目、同页数、同模式的成功样本，忽略破损日志和原始字段',async t=>{
  const source=await build({entryPoints:['src/workspace/performance-history.ts'],bundle:true,format:'esm',platform:'node',write:false})
  const {performanceHistory}=await import('data:text/javascript;base64,'+Buffer.from(source.outputFiles[0].text).toString('base64'))
  const home=await mkdtemp(join(tmpdir(),'coach-history-'))
  t.after(()=>rm(home,{recursive:true,force:true}))
  const dir=join(home,'talk-lab','performance')
  await mkdir(dir,{recursive:true})
  const record=(data)=>JSON.stringify({projectHash:'123abc456def',operation:'save',durationMs:100,pages:27,build:'ccccccc',success:true,notes:'保密',...data})
  await writeFile(join(dir,'perf-2026-12-01.1.jsonl'),[record({build:'aaaaaaa'}),record({build:'aaaaaaa',durationMs:102})].join('\n'))
  await writeFile(join(dir,'perf-2026-12-01.jsonl'),[record({build:'bbbbbbb',durationMs:55}),record({pages:20}),record({cacheHit:true}),record({success:false}),record({projectHash:'222abc456def'}),'bad'].join('\n'))
  const history=await performanceHistory(home)
  assert.deepEqual(history,[{operation:'save',pages:27,mode:'普通',versions:[{build:'bbbbbbb',count:1,medianMs:55},{build:'aaaaaaa',count:2,medianMs:101}]}])
})

const timeline={
  current:{total:18432}, humanInputs:2, toolCalls:8,
  lastModel:'DeepSeek-V3', requests:[{prompt:100,output:20,cacheRead:0}],
  cost:{provider:{
    first:{peak:{uncached:2000,cacheRead:9200,cacheWrite:100,output:9000}},
    second:{off:{uncached:1100,cacheRead:0,cacheWrite:0,output:100}},
  }},
  costRead:{usd:0.0136,ready:true},
}

test('dsh-context contextTimeline 正式字段归一为用量摘要',()=>{
  assert.deepEqual(usageFromTimeline(timeline,123),{
    available:true,input:12400,cacheRead:9200,output:9100,total:18432,toolCalls:8,
    cost:0.0136,currency:'USD',model:'DeepSeek-V3',updatedAt:123,
  })
})

test('缺少计费汇总时按请求统计，不把输入次数或压缩后的上下文当累计 token',()=>{
  const value=usageFromTimeline({humanInputs:2,current:{total:30},requests:[
    {prompt:500,cacheRead:150,output:40},{prompt:100,output:20},
  ]})
  assert.equal(value.input,600)
  assert.equal(value.output,60)
  assert.equal(value.cacheRead,undefined)
  assert.equal(value.total,30)
  assert.equal(usageFromTimeline({humanInputs:2,requests:[]}).available,false)
})

test('正式 sessionProjections.stateOf 读取当前会话并拒绝旧 get 兼容路径',()=>{
  const calls=[]
  const value=readUsage({stateOf:(name,id)=>{calls.push([name,id]);return timeline}},'session-1',456)
  assert.equal(value.available,true)
  assert.deepEqual(calls,[['contextTimeline','session-1']])
  assert.equal(readUsage({get:()=>timeline},'session-1').available,false)
})

test('宿主缺少 dsh-context 或会话数据时返回可解释状态',()=>{
  assert.deepEqual(readUsage(undefined,'session'),{available:false,reason:'宿主未提供 dsh-context 用量服务'})
  assert.deepEqual(readUsage({stateOf:()=>undefined},'session'),{available:false,reason:'暂无用量数据'})
})

test('原生会话用量包含缓存和其他工具，缺失样本不推算费用和当前上下文',()=>{
  const message=usage=>({type:'assistant/message',data:{usage,message:'private'}})
  const events=[message({inputTokens:20,outputTokens:10,cacheReadTokens:800,cacheWriteTokens:30,totalTokens:860}),
    message({inputTokens:1,outputTokens:2}),message(),message({inputTokens:-1,outputTokens:0}),
    {type:'tool/call',data:{name:'bash'}},{type:'tool/call',data:{name:'ppt_studio'}}]
  for(const service of [undefined,{stateOf:()=>undefined},{stateOf:()=>{throw Error('private')}}]){
    assert.deepEqual(sessionUsage(service,'session',events,123),{available:true,input:851,output:12,cacheRead:800,toolCalls:2,reported:2,requests:4,updatedAt:123})
  }
  assert.deepEqual(sessionUsage({stateOf:()=>timeline},'session',events,123),usageFromTimeline(timeline,123))
})

test('区分统计服务不可用、空会话和模型未提供用量',()=>{
  assert.equal(sessionUsage(undefined,'session').reason,'用量服务暂不可用')
  assert.equal(sessionUsage(undefined,'session',[]).reason,'暂无统计')
  assert.equal(sessionUsage(undefined,'session',[{type:'assistant/message'}]).reason,'当前模型未提供用量')
})

test('本机 DSH 安装的 dsh-context 暴露正式投影契约',async t=>{
  const root=process.env.DSH_PROFILE??join(process.env.DSH_HOME??join(homedir(),'.dsh'),'profiles/desktop/node_modules/dsh-context')
  try{await access(root)}catch{t.skip('未安装本机 dsh-context');return}
  const types=await readFile(root+'/lib/index.d.ts','utf8')
  const impl=await readFile(root+'/lib/index.js','utf8')
  for(const field of ['requests','prompt','output','cacheRead','toolCalls','lastModel','costRead']){
    assert.match(types,new RegExp('\\b'+field+'[?]?:'))
  }
  assert.match(types,/contextTimeline/)
  assert.match(impl,/sessionProjections\.register/)
  assert.match(impl,/stateOf/)
})
