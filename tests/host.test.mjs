import {test} from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import {applyHost} from '../host/render.mjs'
import {applyDefinitions} from '../host/definitions.mjs'
import {applyReports} from '../host/reports.mjs'
import pkg from '../package.json' with {type:'json'}
import workspace from '../workspace-assets/host.cjs'

const valid={text:'现场观察到混合信号',evidence:[{id:'P1',quote:'观察到混合信号'}]}
const invalid={text:'其他解释已被排除',evidence:[{id:'R50',quote:'其他解释已被排除'}]}
const study={page:1,question:'如何排除其他解释？',sources:[{id:'P1',text:'观察到混合信号'},{id:'R50',text:'其他解释已被排除'}]}
function harness(t,drive,metrics,sessionProjections,resolve=async()=>({value:'offline'}),get){
  let route, disposed=false, ids=new Set()
  const cleanup=[]
  t.after(()=>{cleanup.reverse().forEach(fn=>fn())})
  workspace.apply({
    credentials:{resolve},effect:fn=>cleanup.push(fn()),
    sessionProjections,
    webServer:{register:r=>{route=r;return ()=>{}}},
    agentDefaultModel:{currentSelection:()=>({provider:'fake',model:'offline'})},
    agents:{get,create:async({setup,sessionId,signal})=>{
      let tool, prompt=''
      setup({tools:{restrict:filter=>assert.deepEqual(filter,{allow:[]}), register:value=>{tool=value}}})
      return {agent:{
        followup:({id,role,source,content})=>{
          assert.equal(role,'user')
          assert.match(id,/^[a-f0-9-]{36}$/)
          assert.ok(!ids.has(id))
          ids.add(id)
          assert.equal(source.kind,'user')
          prompt=content[0].text
          if(tool.name==='coach_sources')assert.ok(!prompt.includes(study.sources[1].text))
        },
        whenIdle:()=>drive?drive(tool,sessionId,signal,prompt):Promise.resolve(),
      },dispose:async()=>{disposed=true}}
    }}
  },undefined,metrics)
  return {ids,disposed:()=>disposed,route:()=>route,request:async function(input,path='research',peer,remoteAddress,origin){
    if(arguments.length<3)peer={principal:{kind:'owner'}}
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(input))]),{
      method:'POST',url:route.path+'/'+path,socket:{remoteAddress},headers:{'x-presentation-coach':'1',origin}})
    let status,body
    await route.handler(req,{writeHead:(s,headers)=>{
      status=s
      if(path==='saved-credential')assert.equal(headers['cache-control'],'no-store')
    },end:b=>{body=JSON.parse(b)}},peer)
    return {status,body}
  }}
}
test('性能日志只接收白名单字段，项目原始 ID 不落盘',async t=>{
  const rows=[]
  const h=harness(t,null,{info:(cat,op,row)=>rows.push(row)})
  const value={operation:'export.pdf',durationMs:328.41,project:'private-project',notes:'sensitive',pages:29}
  await h.request([value,{...value,operation:'unknown'},{...value,durationMs:-1}],'performance')
  assert.equal(rows.length,1)
  assert.equal(rows[0].durationMs,328.41)
  assert.match(rows[0].projectHash,/^[a-f0-9]{12}$/)
  assert.doesNotMatch(JSON.stringify(rows),/sensitive|private-project/)
})
test('用量路由读取 dsh-context 正式 contextTimeline 投影',async t=>{
  const session='a53ccb42-d479-4cc4-bffe-781798501abb'
  const host=harness(t,null,null,{stateOf:(name,id)=>{
    assert.equal(name,'contextTimeline');assert.equal(id,session)
    return {current:{total:18432},humanInputs:1,toolCalls:8,
      requests:[{prompt:12400,cacheRead:9200,output:9100}],lastModel:'DeepSeek-V3',costRead:{usd:0.0136,ready:true}}
  }})
  const result=await host.request({sessionId:session},'usage')
  assert.equal(result.status,200)
  assert.deepEqual(result.body,{available:true,source:'timeline',input:12400,cacheRead:9200,output:9100,total:18432,toolCalls:8,cost:0.0136,currency:'USD',model:'DeepSeek-V3',updatedAt:result.body.updatedAt})
})
test('新版统计路由只向宿主传递匹配的当前会话',async t=>{
  const sessionId='session-a53ccb42-d479-4cc4-bffe-781798501abb'
  const session={id:sessionId,ownEvents:()=>[]},seen=[]
  const host=harness(t,null,null,{getProjections(subject){
    seen.push(subject)
    return {values:{tokenUsage:{uncachedInputTokens:7,cacheReadTokens:1,cacheWriteTokens:2,outputTokens:3}}}
  }},undefined,id=>({id,session}))
  const result=await host.request({sessionId},'call-analysis')
  assert.equal(result.body.usage.source,'native')
  assert.equal(result.body.usage.input,10)
  session.id='other'
  assert.equal((await host.request({sessionId},'usage')).body.available,false)
  assert.deepEqual(seen,[session])
})
test('调用分析与用量共享一次本会话读取，拒绝跨会话事件',async t=>{
  const sessionId='session-a53ccb42-d479-4cc4-bffe-781798501abb'
  let reads=0
  const session={id:sessionId,ownEvents(){
    reads++
    return [{type:'assistant/message',data:{turn:1,step:1,usage:{inputTokens:30,cacheReadTokens:5,outputTokens:15},message:{content:[{text:'private'}]}}}]
  }}
  const h=harness(t,null,null,undefined,undefined,id=>({id,session}))
  const result=await h.request({sessionId},'call-analysis')
  assert.equal(result.status,200)
  assert.equal(result.body.usage.input,35)
  assert.equal(result.body.analysis.ppt,0)
  assert.doesNotMatch(JSON.stringify(result.body),/private/)
  session.id='unrelated'
  assert.equal((await h.request({sessionId},'usage')).body.available,false)
  assert.equal(reads,1)
})
test('原生研读限定会话、只接收已读原文、独立复核并释放会话',async t=>{
  const seen=[]
  const host=harness(t,async(tool,sessionId,signal,prompt)=>{
    seen.push(tool.name)
    if(tool.name==='coach_sources'){
      const run=(action,value,id=sessionId)=>tool.execute({action,value},{agent:{id},signal})
      await assert.rejects(run('read','R50','other'))
      await run('search','混合')
      await run('read','P1')
      const payload=JSON.stringify({claims:[valid,invalid],answer:'自由正文'})
      assert.match(await run('submit',payload),/R50/)
      await run('submit',payload)
    } else if(tool.name==='coach_review'){
      const claim=JSON.parse(prompt.slice(prompt.lastIndexOf('\n')+1))
      await tool.execute({decisions:[{index:claim.index,relation:claim.index===0?'supports':'unrelated',reason:'核查'}]},{agent:{id:sessionId},signal})
    }
  })
  const {status,body}=await host.request(study)
  assert.equal(status,200)
  assert.equal(body.checks[1].status,'unmatched')
  assert.equal(body.answer,valid.text+'【P1】')
  assert.deepEqual(body.activity.map(a=>a.action),['search','read','submit','submit'])
  assert.deepEqual(seen,['coach_sources','coach_review'])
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
  assert.ok(host.disposed())
})
test('追问与独立核查都走原生 Agent，追问长度有硬上限',async t=>{
  const seen=[]
  const host=harness(t,async(tool,sessionId,signal,prompt)=>{
    seen.push(tool.name)
    if(tool.name==='coach_sources'){
      const run=(action,value,id=sessionId)=>tool.execute({action,value},{agent:{id},signal})
      await run('read','P1')
      await run('submit',JSON.stringify({claims:[valid]}))
    } else if(tool.name==='coach_review'){
      const claim=JSON.parse(prompt.slice(prompt.lastIndexOf('\n')+1))
      await tool.execute({decisions:[{index:claim.index,relation:'supports',reason:'有明确观察记录'}]},{agent:{id:sessionId},signal})
    } else if(tool.name==='coach_question'){
      await tool.execute({question:'问'.repeat(61),updates:[]},{agent:{id:sessionId},signal})
    }
  })
  const {body}=await host.request(study)
  assert.equal(body.accepted.length,1)
  assert.deepEqual(seen,['coach_sources','coach_review'])
  assert.equal((await host.request({latest:'原话'},'question')).body.question,'')
  assert.equal(seen.at(-1),'coach_question')
})

const deniedPeers=[undefined,{}, {principal:{kind:'guest'}}, {principal:{kind:'owner'},signal:AbortSignal.abort()}]

test('所有课件、规则与试讲路由要求宿主准入，回环地址不能替代所有者身份',async()=>{
  assert.equal(pkg.engines.dsh,'>=0.2.3')
  const routes=[]
  const ctx={webServer:{register:route=>{routes.push(route);return ()=>{}}}}
  for(const apply of [applyHost,applyDefinitions,applyReports])apply(ctx)
  assert.deepEqual(routes.map(r=>r.path.split('/').pop()).sort(),
    ['audio','deck','definitions','refs','render','report','rules','session','sessions','slide'])
  for(const route of routes){
    assert.equal(route.auth,'required')
    for(const peer of deniedPeers){
      const req={method:'GET',url:route.path,headers:{},socket:{remoteAddress:'127.0.0.1'}}
      let status,body
      await route.handler(req,{writeHead:s=>{status=s},end:b=>{body=JSON.parse(b)}},peer)
      assert.equal(status,403,route.path)
      assert.equal(body.code,'FORBIDDEN')
      assert.ok(body.requestId)
    }
  }
})

test('连接身份来自宿主，非所有者不能管理凭据或更换页面关联',async t=>{
  const host=harness(t)
  assert.equal(host.route().auth,'required')
  for(const peer of deniedPeers) for(const op of ['speech-forget','speech-status','studio-focus','studio-command','studio-result','research','import','export-pdf']){
    assert.equal((await host.request({owner:true},op,peer,'127.0.0.1')).status,403)
  }
  assert.equal((await host.request({},'speech-status',{principal:{kind:'owner'}})).status,200)
})

test('凭据仅本机桌面所有者按固定用途读取，状态不含明文，显示值与语音识别的当前来源一致',async t=>{
  const refs=[]
  let stored=true
  const host=harness(t,null,null,null,async ref=>{
    refs.push(ref)
    if(ref==='PRESENTATION_COACH_QIANWEN_API_KEY')return stored?{value:'test-speech'}:undefined
    if(ref==='PRESENTATION_COACH_JIANGUOYUN')return {value:JSON.stringify({root:'other',password:'test-cloud'})}
    return {value:'system-key'}
  })
  const owner={principal:{kind:'owner'}}
  const path='saved-credential',local='127.0.0.1'
  for(const peer of [undefined,{principal:{kind:'guest'}}]){
    assert.equal((await host.request('speech',path,peer,local)).status,403)
  }
  assert.equal((await host.request('speech',path,owner,'192.0.2.1')).status,403)
  assert.equal((await host.request('speech',path,owner,local,'http://localhost')).status,403)
  assert.equal((await host.request('QIANWEN_API_KEY',path,owner,local)).status,400)
  assert.deepEqual(refs,[])
  assert.deepEqual((await host.request('speech',path,owner,local)).body,{value:'test-speech'})
  assert.equal((await host.request('cloud',path,owner,local)).status,404)
  stored=false
  const status=await host.request({},'speech-status',owner)
  assert.equal(status.body.source,'system')
  assert.ok(!JSON.stringify(status).includes('system-key'))
  assert.deepEqual((await host.request('speech',path,owner,local)).body,{value:'system-key'})
})

test('PDF 转换拒绝无效的文件，不启动 PowerPoint',async t=>{
  const result=await harness(t).request({name:'demo.pptx'},'export-pdf')
  assert.equal(result.status,400)
  assert.match(result.body.error,/无效的 PPTX/)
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
  const pdfExport=await asset('pdf-export.js')
  assert.equal(pdfExport.status,200)
  assert.match(pdfExport.body.toString(),/renderImagePdf/)
  assert.equal((await asset('import-powerpoint.ps1')).status,403)
  assert.equal((await asset('host.cjs')).status,403)
})
