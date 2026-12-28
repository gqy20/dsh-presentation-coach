import {test} from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const bundle=await build({entryPoints:['src/workspace/cloud-queue.ts'],bundle:true,format:'esm',platform:'node',write:false})
const {createCloudQueue}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'))

function setup(run=async()=>{},options={}){
  let now=0,id=0
  const calls=[],errors=[],timers=new Map()
  const clock={now:()=>now,clearTimeout:key=>timers.delete(key),setTimeout(fn,ms){
    timers.set(++id,{fn,due:now+ms});return id
  }}
  const q=createCloudQueue(project=>{calls.push([now,project]);return run(project)},
    {clock,onError:(_,project,at)=>errors.push([now,project,at]),...options})
  async function tick(ms){
    const end=now+ms
    for(;;){
      await new Promise(resolve=>setImmediate(resolve))
      assert.ok(timers.size<=1,'队列只需要一个唤醒计时器')
      const next=timers.entries().next().value
      if(!next||next[1].due>end)break
      timers.delete(next[0]);now=next[1].due;next[1].fn()
    }
    now=end
  }
  return {q,tick,calls,errors,timers}
}

test('手工停写 10 秒、连续 AI 保存快速合并，空 ID 不升级为全库',async()=>{
  const {q,tick,calls}=setup()
  q.saved('a',false);await tick(9000);q.saved('a',false)
  q.saved('b',true);await tick(450);q.saved('b',true)
  q.saved('',true);q.saved('  ',true);q.saved(undefined,false)
  await tick(499);assert.deepEqual(calls,[])
  await tick(9050);assert.deepEqual(calls,[[9950,'b']])
  await tick(1);assert.deepEqual(calls,[[9950,'b'],[19000,'a']])
})

test('在途更新补跑，项目之间及周期任务串行，周期触发不重入',async()=>{
  const first=Promise.withResolvers(),period=Promise.withResolvers()
  const {q,tick,calls}=setup(project=>project===undefined?period.promise:first.promise)
  q.saved('a',true);await tick(500)
  q.saved('a',true);q.saved('b',false);q.periodic();q.periodic()
  await tick(15000);assert.deepEqual(calls,[[500,'a']])
  first.resolve();await tick(0);q.periodic();await tick(1000)
  assert.deepEqual(calls,[[500,'a'],[15500,undefined]])
  period.resolve();await tick(0)
  assert.deepEqual(calls.slice(2),[[16500,'a'],[16500,'b']])
})

test('失败有限退避，周期触发不得绕过重试期限，永久错误不重试',async()=>{
  const {q,tick,calls,errors,timers}=setup(async id=>{throw {retryable:id!=='locked'}})
  q.periodic();await tick(1);q.periodic();q.saved('locked',true)
  await tick(300000)
  assert.deepEqual(calls,[[0,undefined],[501,'locked'],[15000,undefined],[75000,undefined],[255000,undefined]])
  assert.deepEqual(errors.map(e=>e[2]),[15000,undefined,75000,255000,undefined])
  assert.equal(timers.size,0)
})

test('服务端限流推迟整条队列，后续保存无法绕过',async()=>{
  let first=true
  const {q,tick,calls,errors}=setup(async()=>{if(first){first=false;throw {retryAt:90000}}})
  q.saved('a',true);await tick(600);q.saved('a',true);q.saved('b',true)
  await tick(89399);assert.deepEqual(calls,[[500,'a']]);assert.deepEqual(errors,[[500,'a',90000]])
  await tick(1);assert.deepEqual(calls,[[500,'a'],[90000,'b'],[90000,'a']])
})

test('重试合并在途新版本，仍等待最后一次手工保存停止',async()=>{
  const first=Promise.withResolvers()
  const {q,tick,calls}=setup(()=>first.promise,{retryMs:[100]})
  q.saved('a',true);await tick(500);q.saved('a',false);first.reject(Error('offline'))
  await tick(9999);assert.deepEqual(calls,[[500,'a']]);await tick(30000)
  assert.deepEqual(calls,[[500,'a'],[10500,'a']])
})

test('撤销单项目取消待执行及在途重试，不影响其他项目；清空后可接收新保存',async()=>{
  const first=Promise.withResolvers()
  const {q,tick,calls,errors}=setup(id=>id==='a'?first.promise:Promise.resolve())
  q.saved('a',true);await tick(500);q.saved('a',true);q.saved('b',true);q.cancel('a')
  first.reject(Error('offline'));await tick(30000)
  assert.deepEqual(calls,[[500,'a'],[1000,'b']]);assert.deepEqual(errors,[])
  q.periodic();q.saved('c',false);q.cancel();q.saved('d',true);await tick(20000)
  assert.deepEqual(calls.slice(2),[[31000,'d']])
})

test('卸载后不重试、不再执行后续保存或周期任务',async()=>{
  const first=Promise.withResolvers()
  const {q,tick,calls,errors,timers}=setup(()=>first.promise)
  q.periodic();await tick(0);q.saved('a',false);q.dispose()
  first.reject(Error('offline'));q.periodic();q.saved('b',true);await tick(300000)
  assert.deepEqual(calls,[[0,undefined]]);assert.deepEqual(errors,[]);assert.equal(timers.size,0)
})
