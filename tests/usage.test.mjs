import {test} from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {access,readFile} from 'node:fs/promises'
const bundle=await build({entryPoints:['src/workspace/usage.ts'],bundle:true,format:'esm',platform:'node',write:false})
const {readUsage,usageFromTimeline}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'))

const timeline={
  current:{total:18432}, humanInputs:3200, generatedAnswerTokens:9100,
  generatedReasoning:4200, generatedCallTokens:1932, toolCalls:8,
  lastModel:'DeepSeek-V3', requests:[{cacheRead:9200},{cacheRead:0}],
  costRead:{usd:0.0136,ready:true},
}

test('dsh-context contextTimeline 正式字段归一为用量摘要',()=>{
  assert.deepEqual(usageFromTimeline(timeline,123),{
    available:true,input:3200,cacheRead:9200,output:9100,total:18432,toolCalls:8,
    cost:0.0136,currency:'USD',model:'DeepSeek-V3',updatedAt:123,
  })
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
  assert.deepEqual(readUsage({stateOf:()=>undefined},'session'),{available:false,reason:'当前会话暂无用量数据'})
})

test('本机 DSH 安装的 dsh-context 暴露正式投影契约',async t=>{
  const root=process.env.DSH_PROFILE??'C:/Users/gqy17/.dsh/profiles/desktop/node_modules/dsh-context'
  try{await access(root)}catch{t.skip('未安装本机 dsh-context');return}
  const pkg=JSON.parse(await readFile(root+'/package.json','utf8'))
  const types=await readFile(root+'/lib/index.d.ts','utf8')
  const impl=await readFile(root+'/lib/index.js','utf8')
  assert.match(pkg.version,/^0\.97\./)
  assert.match(types,/contextTimeline/)
  assert.match(impl,/sessionProjections\.register/)
  assert.match(impl,/stateOf/)
})
