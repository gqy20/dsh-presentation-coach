import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {realpath,rename,mkdtemp,rm,readFile,writeFile,readdir,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
const {outputFiles}=await build({stdin:{contents:"export * from './src/workspace/project-disk';export * from './src/studio/model'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {projectDisk,parseBackup,blank}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
async function setup(t){
  const home=await realpath(await mkdtemp(join(tmpdir(),'coach-test-')))
  const disk=projectDisk(home)
  t.after(async()=>{disk.close();await rm(home,{recursive:true,force:true})})
  const id=randomUUID()
  const text=JSON.stringify({name:'测试',theme:'academic',pages:[blank('标题')]})
  const run=(action,args={})=>disk.run({id,action,text,...args})
  return {home,disk,id,text,run}
}
test('managed project persists the original location across settings changes and host restarts',async t=>{
  const {run,id,home,disk}=await setup(t)
  const {path,stamp}=await run('create')
  const root=join(home,'other')
  await mkdir(root)
  await run('configure',{path:root})
  assert.ok((await run('create',{id:randomUUID()})).path.startsWith(root))
  await assert.rejects(run('create'),/已有目录/)
  disk.close()
  const reopened=projectDisk(home)
  t.after(()=>reopened.close())
  assert.equal((await reopened.run({id,action:'read'})).path,path)
  const {file}=await run('export',{stamp,format:'pdf',data:Buffer.from('%PDF-1.7').toString('base64')})
  assert.equal(await readFile(join(path,file),'utf8'),'%PDF-1.7')
})
test('external edits invalidate watchers, concurrent writes conflict and stale writers preserve the file',async t=>{
  const {run,text}=await setup(t)
  const {path,stamp}=await run('create')
  const file=join(path,'slides.studio.json')
  await run('read')
  assert.equal((await run('read',{stamp})).text,undefined)
  const data=JSON.parse(await readFile(file,'utf8'))
  data.name='外部修改'
  await writeFile(file,JSON.stringify(data))
  let result
  for(let i=0;i<40&&!result?.text;i++){
    await new Promise(resolve=>setTimeout(resolve,50))
    result=await run('read',{stamp})
  }
  assert.equal(JSON.parse(result.text).name,data.name)
  await assert.rejects(run('write',{stamp}),/冲突/)
  const jobs=await Promise.allSettled([run('write',{stamp:result.stamp,text}),run('write',{stamp:result.stamp,text})])
  assert.deepEqual(jobs.map(x=>x.status),['fulfilled','rejected'])
  const [history]=await readdir(join(path,'.history'))
  assert.equal(JSON.parse(await readFile(join(path,'.history',history),'utf8')).name,data.name)
  await writeFile(file,'{')
  await assert.rejects(run('write',{stamp:jobs[0].value.stamp}))
  assert.equal(await readFile(file,'utf8'),'{')
})
test('managed files reject traversal and foreign project IDs',async t=>{
  const {run}=await setup(t)
  await assert.rejects(run('read',{id:'../other'}))
  const {path}=await run('create')
  const file=join(path,'slides.studio.json')
  const data=JSON.parse(await readFile(file,'utf8'))
  data.pages[0].picture={data:'../a.png'}
  await writeFile(file,JSON.stringify(data))
  await assert.rejects(run('read'),/assets/)
  data.projectId=randomUUID()
  await writeFile(file,JSON.stringify(data))
  await assert.rejects(run('read'),/ID/)
})
test('disk source restores embedded media and follows edits without changing slide IDs',async t=>{
  const {run,text}=await setup(t)
  const deck=JSON.parse(text)
  deck.pages[0].picture={data:'data:image/png;base64,YWJj',ratio:1}
  const original=parseBackup(process.env.COACH_SYNC_FIXTURE?await readFile(process.env.COACH_SYNC_FIXTURE,'utf8'):JSON.stringify(deck))
  const {path,stamp}=await run('create',{text:JSON.stringify(original)})
  const data=JSON.parse(await readFile(join(path,'slides.studio.json'),'utf8'))
  assert.ok((await readdir(join(path,'assets'))).length)
  assert.deepEqual(parseBackup((await run('read')).text),original)
  const index=Math.min(17,data.pages.length-1)
  data.pages[index].title='外部改标题'
  await writeFile(join(path,'slides.studio.json'),JSON.stringify(data))
  const next=await run('read')
  assert.notEqual(next.stamp,stamp)
  const draft=parseBackup(next.text)
  assert.equal(draft.pages[index].title,'外部改标题')
  draft.name='本机改名'
  const after=await run('write',{stamp:next.stamp,text:JSON.stringify(draft)})
  assert.deepEqual(parseBackup(after.text),draft)
})

test('two hosts discover the same project, preserve slide IDs and stop on conflict or damaged assets',async t=>{
  const {home,id,run,text}=await setup(t)
  const deck=JSON.parse(text)
  deck.pages[0].picture={data:'data:image/png;base64,YWJj',ratio:1}
  const {path}=await run('create',{text:JSON.stringify(deck)})
  const other=projectDisk(join(home,'other'))
  t.after(()=>other.close())
  await other.run({action:'configure',path:join(home,'talk-lab','projects')})
  assert.deepEqual((await other.run({action:'discover'})).projects,[{id,path}])
  const result=await other.run({action:'adopt',id})
  assert.equal(JSON.parse(result.text).pages[0].id,deck.pages[0].id)
  const next=await other.run({action:'write',id,stamp:result.stamp,text:JSON.stringify({...deck,name:'second'})})
  assert.equal(JSON.parse((await run('read')).text).name,'second')
  const [name]=await readdir(join(path,'.history'))
  const saved=await readFile(join(path,'.history',name),'utf8')
  assert.match(saved,/assets\//)
  assert.doesNotMatch(saved,/base64/)
  const clash=join(path,'slides.studio (conflict).json')
  await writeFile(clash,'{}')
  await assert.rejects(run('write',{stamp:next.stamp}),/冲突/)
  await rm(clash)
  const [image]=await readdir(join(path,'assets'))
  await writeFile(join(path,'assets',image),'bad')
  await assert.rejects(run('read'),/素材内容/)
  const copy=join(path,'..','copy')
  await mkdir(copy)
  await writeFile(join(copy,'slides.studio.json'),saved)
  await assert.rejects(other.run({action:'adopt',id}),/副本/)
})

test('移动目录须确认旧路径，本机历史和导出不进入同步目录',async t=>{
  const {run,id,text}=await setup(t)
  const {output}=await run('artifacts',{localOnly:true})
  const {path,stamp}=await run('create')
  const moved=path+'-moved'
  await rename(path,moved)
  await assert.rejects(run('rebind',{path:moved,previous:'stale'}),/变化/)
  await run('rebind',{path:moved,previous:path})
  assert.equal((await run('locate')).path,moved)
  const {file}=await run('export',{stamp,format:'pdf',data:Buffer.from('%PDF-test').toString('base64')})
  assert.ok(file.startsWith(join(output,id,'dist')))
  await run('write',{stamp,text:text.replace('测试','更新')})
  assert.equal((await readdir(join(output,id,'.history'))).length,1)
  assert.deepEqual((await readdir(moved)).sort(),['assets','slides.studio.json'])
})

test('中文、空格和组合字符目录重启后仍能定位，拒绝相对目录',async t=>{
  const {home,run,id,disk}=await setup(t)
  const root=join(home,'课件 Café'.normalize('NFD'))
  await mkdir(root)
  await assert.rejects(run('configure',{path:'../课件'}),/绝对路径/)
  await run('configure',{path:root})
  const {path}=await run('create')
  disk.close()
  const reopened=projectDisk(home)
  t.after(()=>reopened.close())
  assert.equal((await reopened.run({id,action:'read'})).path,path)
})

test('本机演示案例只读且不能通过编号越界读取',async t=>{
  const {home,disk,text}=await setup(t)
  const folder=join(home,'talk-lab','examples')
  assert.deepEqual(await disk.run({action:'example'}),{})
  await mkdir(folder)
  await writeFile(join(folder,'one.studio.json'),text)
  await writeFile(join(folder,'index.json'),'[]')
  assert.equal((await disk.run({action:'example'})).text,'[]')
  assert.equal((await disk.run({action:'example',id:'one'})).text,text)
  await assert.rejects(disk.run({action:'example',id:'../one'}),/无效的案例编号/)
})
