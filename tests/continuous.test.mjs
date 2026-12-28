import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const {outputFiles}=await build({entryPoints:['src/studio/agent.ts'],bundle:true,platform:'node',format:'esm',write:false})
const load=async()=>import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64')+'#'+crypto.randomUUID())
const {SlideBridge}=await load()
function setup(agent={id:crypto.randomUUID(),status:'running'},Ctor=SlideBridge){
  const bridge=new Ctor(),hooks={}
  bridge.install({agents:{get:id=>id===agent.id?agent:undefined},on:(k,f)=>hooks[k]=f,tools:{register(){},guard(){}}})
  const base={sessionId:agent.id,token:crypto.randomUUID()}
  const page={title:'开场',body:'正文',notes:'讲稿',layout:'points',seconds:40}
  const target={name:'测试',project:'deck',revision:'v1',section:'1.1',index:0,total:1,pageId:'p1',visualRevision:'a',scope:'page',source:'',page,autoApply:crypto.randomUUID()}
  const focus=(next=target,extra={})=>bridge.focus({...base,target:next,...extra})
  const send=async()=>{
    const message={id:crypto.randomUUID(),source:{kind:'user'}}
    hooks['agent/inbox/inserted']({agent,message})
    const {messages}=await hooks['agent/pre-step']({agent,messages:[message]},async()=>({kind:'enter',messages:[message]}))
    return messages[1]?.content[0].text.match(/ref=([a-f0-9-]+)/)?.[1]
  }
  const call=async(action,ref,payload,who=agent)=>{
    const args={action,ref,payload:JSON.stringify(payload)},exec={agent:who,signal:AbortSignal.timeout(5000)}
    const error=bridge.guard({...exec,arguments:args,name:'ppt_studio'})
    if(error)throw Error(error)
    return JSON.parse(await bridge.tool.execute(args,exec))
  }
  const take=()=>bridge.focus(base).answer
  const ack=(answer,data)=>assert.equal(bridge.commands.reply(agent.id,answer.receipt,'',JSON.stringify(data)),true)
  return {base,bridge,hooks,agent,target,focus,send,call,take,ack}
}
const update=title=>({updates:[{number:1,title}]})
async function duringSave(scope='page'){
  const f=setup()
  if(scope!=='page')Object.assign(f.target,{scope,snapshots:[{...f.target.page,number:1,pageId:'p1',section:'1.1',source:''}]})
  f.focus()
  const old=await f.send();await f.call('read',old,[1])
  const save=f.call('batch',old,update('新版')),answer=f.take()
  f.bridge.focus({...f.base,suspend:true})
  const message={id:crypto.randomUUID(),source:{kind:'user'}},messages=[message]
  f.hooks['agent/inbox/inserted']({agent:f.agent,message})
  const step=async()=>{
    const result=await f.hooks['agent/pre-step']({agent:f.agent,messages},async()=>({kind:'enter',messages}))
    return result.messages[1]?.content[0].text.match(/ref=([a-f0-9-]+)/)?.[1]
  }
  const resume=(changes={})=>f.focus({...f.target,revision:'v2',page:{...f.target.page,title:'新版'},...changes},{resume:true})
  const finish=async(state='saved')=>{f.ack(answer,{state});await save}
  return {...f,old,answer,step,resume,finish}
}
test('保存时发送继续，右栏已同步后跨轮只发新版引用，必须重读并开启新任务',async()=>{
  const f=await duringSave();await f.finish();f.resume()
  const ref=await f.step();assert.ok(ref);assert.notEqual(ref,f.old)
  await assert.rejects(f.call('read',f.old,[1]),/REF_SUPERSEDED/)
  await assert.rejects(f.call('batch',ref,update('重放')),/READ_REQUIRED/)
  assert.equal((await f.call('read',ref,[1]))[0].title,'新版')
  const save=f.call('batch',ref,update('第三版')),answer=f.take()
  assert.notEqual(answer.taskId,f.answer.taskId);assert.equal(answer.revision,'v2')
  f.ack(answer,{state:'saved'});await save
})
test('整稿授权容许保存后新增页面，选页授权不能转移给相同页码的新页面',async()=>{
  const f=await duringSave('all');await f.finish()
  const extra={...f.target.snapshots[0],number:2,pageId:'p2',title:'新增页'}
  f.resume({total:2,snapshots:[...f.target.snapshots,extra]})
  const ref=await f.step();assert.ok(ref)
  assert.equal((await f.call('read',ref,[2]))[0].title,'新增页')
  const g=await duringSave('selected');await g.finish()
  g.resume({pageId:'p2',snapshots:[{...extra,number:1}]})
  assert.equal(await g.step(),undefined);assert.equal((await g.call('status')).ref,undefined)
})
test('先进入下一轮，保存回执与新快照都到达后才恢复编辑',async()=>{
  const f=await duringSave();assert.equal(await f.step(),undefined)
  assert.equal((await f.call('status')).state,'saving')
  await f.finish();f.focus()
  assert.equal((await f.call('status')).state,'sync_pending')
  f.resume();const {ref}=await f.call('status');assert.ok(ref)
  assert.equal((await f.call('read',ref,[1]))[0].title,'新版')
})
test('面板先刷新，第二次继续也须等待同一批回执',async()=>{
  const f=await duringSave();await f.step();f.resume()
  assert.equal(await f.send(),undefined)
  assert.equal((await f.call('status')).state,'saving')
  await f.finish()
  assert.equal((await f.call('status',undefined,undefined,{...f.agent})).ref,undefined)
  const {ref}=await f.call('status');assert.ok(ref)
  await assert.rejects(f.call('batch',ref,update('重放')),/READ_REQUIRED/)
})
test('未知回执只允许核对，不重放已发出的修改',async()=>{
  const f=await duringSave();await f.finish('unknown');f.resume();await f.step()
  const {ref,state}=await f.call('status');assert.ok(ref);assert.equal(state,'unknown')
  await f.call('read',ref,[1]);await assert.rejects(f.call('batch',ref,update('重放')),/ALREADY_SUBMITTED/)
})
test('保存中断开、换项目、换页、授权撤销再恢复均不得跨轮绑定',async()=>{
  for(const change of [f=>f.bridge.focus({...f.base,clear:true}),f=>f.resume({project:'other'}),
    f=>f.resume({pageId:'other'}),f=>f.resume({autoApply:undefined}),f=>f.focus(f.target,{token:crypto.randomUUID()})]){
    const f=await duringSave();await f.finish();change(f);f.resume()
    assert.equal(await f.step(),undefined);assert.equal((await f.call('status')).ref,undefined)
  }
})
test('同一任务保存后立即核对新版并继续编辑，同一任务标识，通知先后均安全',async()=>{
  const {focus,target,call,send,take,ack,bridge,base}=setup()
  focus();const ref=await send();await call('read',ref,[1])
  const save=call('batch',ref,update('新版')),a=take()
  assert.ok(a.taskId);bridge.focus({...base,suspend:true});ack(a,{state:'saved'});await save
  const read=call('read',ref,[1]);focus({...target,revision:'v2',page:{...target.page,title:'新版'}},{resume:true})
  assert.equal((await read)[0].title,'新版')
  const second=call('batch',undefined,update('第三版')),b=take()
  assert.equal(b.taskId,a.taskId);assert.equal(b.revision,'v2')
  focus({...target,revision:'v3',page:{...target.page,title:'第三版'}});ack(b,{state:'saved'});await second
  const audit=call('audit',ref,{pages:[1]});const review=take();assert.equal(review.revision,'v3');ack(review,{issues:[]});await audit
  assert.equal((await call('context',ref)).page.title,'第三版')
  assert.notEqual(await send(),ref)
})
test('相同字段拒绝覆盖，独立变更沿用最新稿件，重读后允许编辑',async()=>{
  const {focus,target,call,send,take,ack}=setup();focus();const ref=await send();await call('read',ref,[1])
  focus({...target,revision:'v2',page:{...target.page,notes:'手改'}})
  const save=call('batch',ref,update('第二版')),answer=take();assert.equal(answer.revision,'v2');ack(answer,{state:'saved'});await save
  focus({...target,revision:'v3',page:{...target.page,title:'第二版',notes:'手改'}});await call('read',ref,[1])
  focus({...target,revision:'v4',page:{...target.page,title:'手改标题'}})
  await assert.rejects(call('batch',ref,update('冲突')),/REVISION_CONFLICT/);assert.equal(take(),undefined)
  assert.equal((await call('read',ref,[1]))[0].title,'手改标题')
  const ok=call('batch',ref,update('确认后修改'));ack(take(),{state:'saved'});await ok
})
test('热重载后仅同一运行实例、面板令牌、项目与范围恢复，不继承已读标记',async()=>{
  const old=setup();old.focus();const ref=await old.send();await old.call('read',ref,[1])
  const next=setup(old.agent,(await load()).SlideBridge)
  next.focus(old.target,{resume:true});assert.equal((await next.call('status')).ref,undefined)
  const live=setup(old.agent,(await load()).SlideBridge);live.bridge.focus({...old.base,target:{...old.target,revision:'v2'},resume:true})
  assert.equal((await live.call('status',undefined,undefined,{...old.agent})).ref,undefined)
  const recovered=(await live.call('status')).ref;assert.ok(recovered);assert.notEqual(recovered,ref)
  await assert.rejects(live.call('batch',recovered,update('旧数据')),/READ_REQUIRED/)
  assert.equal((await live.call('read',recovered,[1]))[0].title,'开场')
  live.bridge.focus({...old.base,clear:true});assert.equal(live.bridge.focus({...old.base,target:old.target,resume:true}).linked,false)
  assert.equal((await live.call('status')).ref,undefined)
})
test('热加载后再次断线可续期，恢复仅限原稿，不能访问项目库或新建',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const old=setup();old.focus();await old.send()
  const live=setup(old.agent),resume=()=>live.bridge.focus({...old.base,target:old.target,resume:true})
  resume();const first=(await live.call('status')).ref;assert.ok(first)
  for(const action of ['projects','create','open','templates'])await assert.rejects(live.call(action),/当前用户会话/)
  t.mock.timers.tick(61000);assert.equal((await live.call('status')).linked,false)
  resume();const second=(await live.call('status')).ref;assert.ok(second);assert.notEqual(first,second)
  assert.equal((await live.call('read',second,[1]))[0].title,'开场')
})
test('仅查看可读不可写，授权收窄立即拒绝旧引用',async()=>{
  const {focus,call,send,target}=setup();focus();const ref=await send();await call('read',ref,[1]);focus({...target,readOnly:true})
  await assert.rejects(call('read',ref,[1]),/SCOPE_CHANGED/)
  const next=await send();assert.equal((await call('status',next)).autoApply,false)
  for(const a of ['batch','propose','edit'])await assert.rejects(call(a,next,update('不允许')),/SCOPE_DENIED/)
})
test('未知回执不重放，刷新后依旧只允许核实',async()=>{
  const f=setup();f.focus();const ref=await f.send();await f.call('read',ref,[1]);const save=f.call('batch',ref,update('提案'));f.ack(f.take(),{state:'unknown'});await save
  f.focus({...f.target,revision:'v2'});await f.call('read',ref,[1]);await assert.rejects(f.call('batch',ref,update('提案')),/ALREADY_SUBMITTED/)
  const next=setup(f.agent);next.bridge.focus({...f.base,target:f.target,resume:true});const r=(await next.call('status')).ref
  await next.call('read',r,[1]);await assert.rejects(next.call('batch',r,update('提案')),/ALREADY_SUBMITTED/)
})
