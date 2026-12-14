import {test} from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import workspace from '../workspace-assets/host.cjs'

const valid={text:'现场观察到混合信号',evidence:[{id:'P1',quote:'观察到混合信号'}]}
const invalid={text:'其他解释已被排除',evidence:[{id:'R50',quote:'其他解释已被排除'}]}
const study={page:1,question:'如何排除其他解释？',sources:[{id:'P1',text:'观察到混合信号'},{id:'R50',text:'其他解释已被排除'}]}
function harness(t,drive){
  let route, disposed=false, calls=[], ids=new Set()
  const cleanup=[]
  const original=global.fetch
  global.fetch=async(_,options)=>{
    const messages=JSON.parse(options.body).messages
    calls.push(messages)
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(messages[0].content.includes('独立核查员')
      ? {decisions:[{index:0,relation:'supports',reason:'有明确观察记录'}]}
      : {claims:[valid],question:'问'.repeat(61)})}}]})}
  }
  t.after(()=>{global.fetch=original;cleanup.reverse().forEach(fn=>fn())})
  workspace.apply({
    credentials:{resolve:async()=>({value:'offline'})},effect:fn=>cleanup.push(fn()),
    webServer:{register:r=>{route=r;return ()=>{}}},
    agentDefaultModel:{currentSelection:()=>({provider:'fake',model:'offline'})},
    agents:{create:async({setup,sessionId,signal})=>{
      let tool
      setup({tools:{restrict:filter=>assert.deepEqual(filter,{allow:[]}), register:value=>{tool=value}}})
      return {agent:{
        followup:({id,role,source,content})=>{
          assert.equal(role,'user')
          assert.match(id,/^[a-f0-9-]{36}$/)
          assert.ok(!ids.has(id))
          ids.add(id)
          assert.equal(source.kind,'user')
          assert.ok(!content[0].text.includes(study.sources[1].text))
        },
        whenIdle:()=>drive((action,value,id=sessionId)=>tool.execute({action,value},{agent:{id},signal})),
      },dispose:async()=>{disposed=true}}
    }}
  })
  return {calls,ids,disposed:()=>disposed,route:()=>route,request:async (input,path='research',peer)=>{
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(input))]),{
      method:'POST',url:route.path+'/'+path,headers:{'x-presentation-coach':'1'}})
    let status,body
    await route.handler(req,{writeHead:s=>{status=s},end:b=>{body=JSON.parse(b)}},peer)
    return {status,body}
  }}
}
test('原生研读限定会话、只接收已读原文、独立复核并释放会话',async t=>{
  const host=harness(t,async run=>{
    await assert.rejects(run('read','R50','other'))
    await run('search','混合')
    await run('read','P1')
    const payload=JSON.stringify({claims:[valid,invalid],answer:'自由正文'})
    assert.match(await run('submit',payload),/R50/)
    await run('submit',payload)
  })
  const {status,body}=await host.request(study)
  assert.equal(status,200)
  assert.equal(body.checks[1].status,'unmatched')
  assert.equal(body.answer,valid.text+'【P1】')
  assert.deepEqual(body.activity.map(a=>a.action),['search','read','submit','submit'])
  assert.equal(host.calls.length,1)
  assert.ok(!host.calls[0][1].content.includes('R50'))
  assert.ok(host.disposed())
})
test('0.3 原生研读每轮发送有身份的用户消息，未提交时不误报权限原因',async t=>{
  const host=harness(t,async()=>{})
  for(let i=0;i<2;i++){
    const {status,body}=await host.request(study)
    assert.equal(status,400)
    assert.match(body.error,/未收到可核查结论/)
    assert.doesNotMatch(body.error,/权限/)
  }
  assert.equal(host.ids.size,2)
})
test('原生会话失败时释放句柄，不擅自切换服务商',async t=>{
  const host=harness(t,async()=>{throw Error('offline')})
  const {status}=await host.request(study)
  assert.equal(status,400)
  assert.equal(host.calls.length,0)
  assert.ok(host.disposed())
})
test('直接研读亦需第二次独立核查，现场问题长度有硬上限',async t=>{
  const host=harness(t)
  const {body}=await host.request({...study,engine:'qwen'})
  assert.equal(body.accepted.length,1)
  assert.equal(host.calls.length,2)
  assert.equal((await host.request({latest:'原话'},'question')).body.question,'')
})

test('0.3 连接身份来自宿主，非所有者不能管理凭据或更换页面关联',async t=>{
  const host=harness(t)
  const peer={principal:{kind:'guest'}}
  for(const op of ['speech-forget','speech-status','studio-focus','research','import']){
    assert.equal((await host.request({owner:true},op,peer)).status,403)
  }
  assert.equal((await host.request({},'speech-status',{principal:{kind:'owner'}})).status,200)
  assert.equal(host.calls.length,0)
})

test('新宿主使用 DSH 鉴权，访问者只能读取公共界面资源',async t=>{
  const {route}=harness(t)
  assert.equal(route().auth,'required')
  async function asset(name){
    const request=Object.assign(Readable.from([]),{method:'GET',url:route().path+'/'+name,headers:{}})
    let response
    await route().handler(request,{
      writeHead:(status,headers)=>{response={status,headers}},
      end:body=>{response.body=body},
    },{principal:{kind:'guest'}})
    return response
  }
  const css=await asset('client.css')
  assert.equal(css.status,200)
  assert.equal(css.headers['content-type'],'text/css')
  assert.match(css.body.toString(),/coach-styles-loaded/)
  assert.equal((await asset('import-powerpoint.ps1')).status,403)
  assert.equal((await asset('host.cjs')).status,403)
})
