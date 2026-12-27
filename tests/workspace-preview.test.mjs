import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({entryPoints:['src/studio/agent.ts'],bundle:true,platform:'node',format:'esm',write:false})
const {SlideBridge}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const image={role:'figure',ref:'assets/new.png'}
const batch={directory:'demo',updates:[{number:1,variant:'figure-top',images:[image]}]}
async function setup(scope='all'){
  const bridge=new SlideBridge(),hooks={},paths=[]
  const agent={id:'session'},base={sessionId:agent.id,token:crypto.randomUUID()}
  bridge.install({on:(name,fn)=>hooks[name]=fn,tools:{register(){},guard(){}}})
  bridge.workspace={workingDirectory:{ensure:async()=>'/project'},fs:{resolve:async path=>path,contains:()=>true,
    stat:async()=>({type:'file'}),readBytes:async path=>{paths.push(path);return Buffer.from('example')}}}
  const page={title:'演示',layout:'course',body:'示例',seconds:60,notes:''}
  const course={kind:'figure-top',images:[{role:'figure',ref:'assets/old.png'}]}
  const target={index:0,total:2,scope,project:'demo',pageId:'p1',revision:'rev',name:'样稿',section:'1.1',page,source:'',course,hasPicture:true,
    snapshots:[1,2].map(number=>({...page,number,section:`1.${number}`,source:'',course,hasPicture:true}))}
  bridge.focus({...base,target})
  const message={id:crypto.randomUUID(),source:{kind:'user'}}
  hooks['agent/inbox/inserted']({agent,message})
  const {messages}=await hooks['agent/pre-step']({agent,messages:[message]},async()=>({kind:'enter',messages:[message]}))
  const ref=messages[1].content[0].text.match(/ref=([a-f0-9-]+)/)[1]
  const sent=[],request=bridge.commands.request.bind(bridge.commands)
  bridge.commands.request=(...args)=>{
    const pending=request(...args)
    const {answer}=bridge.focus(base)
    sent.push(answer)
    bridge.commands.reply(agent.id,answer.receipt,'',JSON.stringify(answer.previewPage?{boxes:[]}:{state:'saved'}))
    return pending
  }
  const run=(action,payload)=>bridge.tool.execute({action,ref,payload:JSON.stringify(payload)},{agent,signal:AbortSignal.timeout(2000)})
  return {run,bridge,base,sent,paths}
}

test('预览使用正式批次的素材与设计，允许反复预览及一次提交',async()=>{
  const {run,sent,paths}=await setup()
  const changes={...batch,design:{designRules:'大图，深色背景'},footer:'none',theme:'indigo'}
  await run('preview',{number:1,...changes})
  await run('preview',{number:1,design:changes.design})
  assert.deepEqual(sent[1].batch,{design:changes.design})
  await run('batch',changes)
  assert.deepEqual(sent[0].batch,sent[2].batch)
  assert.deepEqual(sent[0].media,sent[2].media)
  assert.equal(sent[0].media[image.ref],Buffer.from('example').toString('base64'))
  assert.deepEqual(paths,['demo/assets/new.png','demo/assets/new.png'])
  await assert.rejects(run('batch',changes))
})

test('预览先校验授权与路径，复用授权素材，读取中解绑则放弃候选',async()=>{
  const {run,bridge,base,sent,paths}=await setup('page')
  await assert.rejects(run('preview',{number:1,...batch,design:{designRules:'越权'}}))
  await assert.rejects(run('preview',{number:1,...batch,updates:[...batch.updates,{number:2,title:'越权'}]}))
  await assert.rejects(run('preview',{number:1,...batch,directory:'../other'}))
  await assert.rejects(run('preview',{number:1,...batch,delete:[2]}))
  await run('preview',{number:1,...batch,updates:[{...batch.updates[0],images:[{...image,ref:'assets/old.png'}]}]})
  assert.deepEqual(paths,[])
  bridge.workspace.fs.readBytes=async()=>{bridge.focus({...base,clear:true});return Buffer.from('x')}
  await assert.rejects(run('preview',{number:1,...batch}))
  assert.equal(sent.length,1)
})

test('自由画布新图也走临时授权导入',async()=>{
  const {run,paths,sent}=await setup()
  const canvas={mode:'free',items:[{kind:'image',id:'hero',x:0,y:0,w:1280,h:720,ref:image.ref,fit:'cover'}]}
  await run('preview',{number:1,directory:'.',updates:[{number:1,canvas}]})
  assert.deepEqual(paths,['assets/new.png'])
  assert.equal(sent[0].media[image.ref],Buffer.from('example').toString('base64'))
})
