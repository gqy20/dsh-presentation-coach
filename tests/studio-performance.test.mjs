import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rm,readFile,readdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const modules=['studio/commands','studio/command-notices','studio/decoded-image','studio/directory','studio/model','workspace/project-disk']
const {outputFiles}=await build({stdin:{contents:modules.map(name=>`export * from './src/${name}'`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
globalThis.indexedDB={open:()=>({})}
const {Commands,listenCommands,decodedImage,projectDisk,createManaged,saveDirectory,blank}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))

test('通知按会话和授权隔离，只有领取会改变状态，回执计时与命令一致',async t=>{
  const commands=new Commands(),controller=new AbortController(),{signal}=controller
  t.after(()=>commands.close())
  const token=randomUUID(),timings={}
  const other=[commands.wait('s',undefined,signal),commands.wait('s','other',signal),commands.wait('t',token,signal)]
  const notice=commands.wait('s',token,signal)
  const reply=commands.request('s',{kind:'batch',token},new AbortController().signal,undefined,timings)
  assert.equal(await notice,true)
  assert.equal(await commands.wait('s',token,signal),true)
  assert.equal(commands.hasPending('s'),true)
  assert.equal(commands.take('s'),undefined)
  const command=commands.take('s',token)
  assert.ok(timings.queueMs>=0)
  assert.equal(commands.take('s',token),undefined)
  other.push(commands.wait('s',token,signal))
  assert.equal(commands.reply('s','wrong'),false)
  assert.equal(timings.ackMs,undefined)
  assert.equal(commands.reply('s',command.id,undefined,'ok'),true)
  assert.equal(await reply,'ok')
  assert.ok(timings.ackMs>=0)
  assert.equal(commands.hasPending('s'),false)
  controller.abort()
  assert.deepEqual(await Promise.all(other),[false,false,false,false])
})

test('通知后撤销不能领取，关闭时释放等待者',async()=>{
  const commands=new Commands(),{signal}=new AbortController()
  const reply=commands.request('s',{kind:'open'},signal)
  assert.equal(await commands.wait('s',undefined,signal),true)
  commands.revoke('s')
  await assert.rejects(reply,/已失效/)
  assert.equal(commands.take('s'),undefined)
  const idle=commands.wait('s',undefined,signal)
  commands.close()
  assert.equal(await idle,false)
})

test('等待中的面板收到通知再领取，已暂停的关联不领取',async t=>{
  const commands=new Commands(),token=randomUUID(),{signal}=new AbortController()
  t.after(()=>commands.close())
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    assert.ok(path.endsWith('/studio-wait'))
    const input=JSON.parse(options.body)
    return Response.json({ready:await commands.wait(input.sessionId,input.token,options.signal)})
  })
  let active=true,received=0
  const receive=async()=>{
    received++
    const command=commands.take('s',token)
    commands.reply('s',command.id,undefined,'ok')
  }
  const first=listenCommands('s',token,()=>active,receive)
  const pending=commands.request('s',{kind:'batch',token},signal)
  active=false
  await new Promise(resolve=>setImmediate(resolve))
  first.stop()
  assert.equal(received,0)
  active=true
  const second=listenCommands('s',token,()=>active,receive)
  t.after(()=>second.stop())
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(received,1)
  assert.equal(await pending,'ok')
})

test('旧宿主通知失败后恢复轮询，卸载时取消请求',async t=>{
  let received=0,signal
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    signal=options.signal
    if(path.endsWith('/studio-wait')&&JSON.parse(options.body).sessionId==='old')return new Response('{}',{status:404})
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)))
  })
  const old=listenCommands('old',undefined,()=>true,async()=>{received++})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(old.listening(),false)
  old.stop()
  const current=listenCommands('new',undefined,()=>true,async()=>{received++})
  current.stop()
  assert.equal(signal.aborted,true)
  assert.equal(received,0)
})

test('相同素材共享解码且容量有限，跳过 GIF、超大图与失败结果',async t=>{
  let failed=false
  globalThis.Image=class {
    naturalWidth=1200
    naturalHeight=800
    async decode(){
      if(this.src.endsWith('bad')&&!failed){failed=true;throw Error('decode')}
      if(this.src.endsWith('large'))this.naturalHeight=10000
    }
  }
  t.after(()=>delete globalThis.Image)
  const key='data:image/png;base64,'
  const first=decodedImage(key+'ok')
  assert.equal(first,decodedImage(key+'ok'))
  await first
  assert.equal(first,decodedImage(key+'ok'))
  await assert.rejects(decodedImage(key+'bad'),/decode/)
  await decodedImage(key+'bad')
  for(const src of ['data:image/gif;base64,abc',key+'large'])assert.notEqual(await decodedImage(src),await decodedImage(src))
  for(let i=0;i<16;i++)await decodedImage(key+i)
  assert.notEqual(first,decodedImage(key+'ok'))
})

test('托管源稿只上传新素材，历史版本可复原，拒绝未知引用和落盘损坏',async t=>{
  const home=await mkdtemp(join(tmpdir(),'studio-perf-'))
  const disk=projectDisk(home),id=randomUUID()
  t.after(async()=>{disk.close();await rm(home,{recursive:true,force:true})})
  let input,result
  t.mock.method(globalThis,'fetch',async(_,options)=>{
    input=JSON.parse(options.body)
    result=await disk.run(input)
    return Response.json(result)
  })
  const media='data:image/png;base64,'+Buffer.alloc(1024*512,7).toString('base64')
  const deck={name:'原稿',theme:'academic',pages:[{...blank(),picture:{data:media,ratio:1}},blank()]}
  const base=await createManaged(id,deck)
  const pages=[...deck.pages]
  pages[1]={...pages[1],picture:{data:'data:image/jpeg;base64,YWJj',ratio:1}}
  const next=await saveDirectory(base.root,{...deck,name:'修改',pages},base)
  assert.ok(input.text.length<2000)
  assert.ok(input.text.includes('studio:asset:')&&input.text.includes('YWJj'))
  assert.equal(result.text,undefined)
  assert.equal(JSON.parse((await disk.run({action:'read',id})).text).pages[0].picture.data,media)
  const history=join(base.root.name,'.history'),[name]=await readdir(history)
  const prior=JSON.parse(await readFile(join(history,name),'utf8'))
  assert.equal(prior.name,'原稿')
  await assert.rejects(disk.run({...input,stamp:next.stamp,text:input.text.replace(/studio:asset:[a-f0-9]+/,'studio:asset:bad')}),/素材已变化/)
  await writeFile(join(base.root.name,prior.pages[0].picture.data),'changed')
  await assert.rejects(saveDirectory(base.root,deck,next),/素材内容/)
})
