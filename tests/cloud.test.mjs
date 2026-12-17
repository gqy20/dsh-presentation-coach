import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {mkdtemp,mkdir,readFile,writeFile,rm,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID,createHash} from 'node:crypto'
const out=await build({entryPoints:['src/workspace/cloud.ts'],platform:'node',bundle:true,write:false,format:'esm'})
const {cloudSync}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'))
async function setup(t,missingParent=false){
  const home=await mkdtemp(join(tmpdir(),'coach-dav-'))
  t.after(()=>rm(home,{force:true,recursive:true}))
  const remote=new Map(),calls=[]
  let rev=0,rejectPut=false,rate=false
  const request=async(url,{method,headers,body,redirect})=>{
    assert.ok(url.startsWith('https://dav.jianguoyun.com/dav/'))
    assert.equal(redirect,'error')
    calls.push(method)
    if(rate)return new Response('',{status:429})
    if(headers.Authorization!=='Basic '+Buffer.from('a@test.com:secret').toString('base64'))return new Response('',{status:401})
    if(missingParent&&!rev&&method==='GET')return new Response('',{status:409})
    if(missingParent&&!rev&&method==='PROPFIND'&&!url.endsWith('/dav/'))return new Response('',{status:404})
    if(method==='PROPFIND')return new Response('',{status:207})
    if(method==='MKCOL')return new Response('',{status:201})
    if(method==='GET')return remote.has(url)?new Response(remote.get(url),{headers:{etag:'"'+rev+'"'}}):new Response('',{status:404})
    if(url.endsWith('coach-v1.json')){
      if(rejectPut)return new Response('',{status:412})
      if(rev)assert.equal(headers['If-Match'],'"'+rev+'"')
      else assert.equal(headers['If-None-Match'],'*')
      rev++
    }
    remote.set(url,Buffer.from(body))
    return new Response('',{status:201})
  }
  async function device(name){
    let saved
    const root=join(home,name)
    await mkdir(root)
    const run=cloudSync({resolve:async()=>saved?{value:saved}:undefined,set:async(_,v)=>{saved=v},unset:async()=>{saved=undefined}},
      async()=>root,async()=>({enabled:true,audio:false}),join(home,'cfg-'+name),request)
    const connect={root,account:'a@test.com',password:'secret',folder:'课件',personal:true}
    return {root,run,connect,sync:(preferences)=>run({root,action:'sync',preferences})}
  }
  return {device,remote,calls,conflict:()=>{rejectPut=true},rate:()=>{rate=true}}
}
test('DAV test never saves a password or sends files, disconnect forgets credentials',async t=>{
  const {device,calls,rate}=await setup(t)
  const {run,connect}=await device('a')
  await assert.rejects(run({...connect,action:'test',password:'wrong'}),/密码/)
  await assert.rejects(run({...connect,action:'test',folder:'../abc'}),/文件夹/)
  assert.deepEqual(await run({...connect,action:'test'}),{tested:true})
  assert.equal((await run({action:'status'})).connected,false)
  const response=await run({...connect,action:'connect'})
  assert.equal(response.connected,true)
  assert.ok(!JSON.stringify(response).includes('secret'))
  assert.deepEqual(calls,['PROPFIND','PROPFIND','PROPFIND'])
  await run({action:'disconnect'})
  assert.equal((await run({action:'status'})).connected,false)
  rate()
  await assert.rejects(run({...connect,action:'test'}),/繁忙/)
  await assert.rejects(run({...connect,action:'test'}),/频繁/)
})
test('two DAV clients deduplicate media, filter files and retain both sides of conflicts',async t=>{
  const {device,remote,calls,conflict}=await setup(t)
  const a=await device('a'),b=await device('b')
  for(const d of [a,b])await d.run({...d.connect,action:'connect'})
  const id=randomUUID(),dir=join(a.root,'talk'),path=join(dir,'slides.studio.json')
  const image=createHash('sha256').update('img').digest('hex')+'.png'
  const deck={name:'A',theme:'academic',projectId:id,pages:[{id:'one',seconds:60,title:'Title',layout:'points',notes:'',source:'',body:'text',picture:{data:'assets/'+image,ratio:1}}]}
  await mkdir(join(dir,'assets'),{recursive:true})
  await writeFile(join(dir,'assets',image),'img')
  await writeFile(path,JSON.stringify(deck))
  await writeFile(join(dir,'private.md'),'private')
  const audio=join(a.root,'rehearsals','audio')
  await mkdir(audio,{recursive:true})
  await writeFile(join(audio,'audio.wav'),'private')
  const pref=JSON.stringify({rules:'short'})
  await a.sync(pref)
  assert.ok([...remote.values()].every(b=>!b.toString().includes('private')))
  calls.length=0
  await a.sync(pref)
  assert.deepEqual(calls,['GET'])
  assert.equal((await b.sync('{}')).preferences,pref)
  const other=join(b.root,'PPT-'+id,'slides.studio.json')
  assert.equal(JSON.parse(await readFile(other)).name,'A')
  assert.equal(await readFile(join(b.root,'PPT-'+id,'assets',image),'utf8'),'img')
  await b.sync(pref)
  await writeFile(other,JSON.stringify({...deck,name:'B'}))
  await b.sync(pref)
  await a.sync(pref)
  assert.equal(JSON.parse(await readFile(path)).name,'B')
  assert.equal((await readdir(join(dir,'.history'))).length,1)
  await writeFile(path,JSON.stringify({...deck,name:'A2'}))
  await writeFile(other,JSON.stringify({...deck,name:'B2'}))
  await b.sync(pref)
  assert.deepEqual((await a.sync(pref)).conflicts,['project/'+id])
  assert.equal(JSON.parse(await readFile(path)).name,'A2')
  conflict()
  await writeFile(other,JSON.stringify({...deck,name:'B3'}))
  await assert.rejects(b.sync(pref),/双方内容/)
})

test('DAV shares portable reports and decisions, skips recordings and rejects corrupted objects',async t=>{
  const {device,remote}=await setup(t)
  const a=await device('a'),b=await device('b')
  for(const d of [a,b])await d.run({...d.connect,action:'connect'})
  const id=randomUUID(),event=randomUUID(),digest=createHash('sha256').update('slides').digest('hex')
  const dir=join(a.root,'rehearsals')
  for(const name of ['objects','reports','tracks','reviews'])await mkdir(join(dir,name),{recursive:true})
  await writeFile(join(dir,'objects',digest+'.bin'),'slides')
  const report={id,version:1,report:{portable:true},files:[{kind:'deck',hash:digest}]}
  await writeFile(join(dir,'reports',id+'.json'),JSON.stringify(report))
  await writeFile(join(dir,'tracks',id+'.json'),'private audio metadata')
  await writeFile(join(dir,'reviews',event+'.json'),JSON.stringify({id:event,version:1,report:id}))
  await a.sync()
  const url=[...remote.keys()].find(url=>url.endsWith(digest))
  remote.set(url,Buffer.from('broken'))
  await assert.rejects(b.sync(),/校验/)
  remote.set(url,Buffer.from('slides'))
  await b.sync()
  assert.deepEqual(JSON.parse(await readFile(join(b.root,'rehearsals','reports',id+'.json'))),report)
  assert.deepEqual(await readdir(join(b.root,'rehearsals','reviews')),[event+'.json'])
  assert.ok([...remote.values()].every(b=>!b.toString().includes('private audio')))
})

test('Nutstore 409 on missing parent checks folder first and persists a redacted trace on failure',async t=>{
  const {device,calls,rate}=await setup(t,true)
  const a=await device('a')
  await a.run({...a.connect,action:'connect'})
  calls.length=0
  const events=[]
  const result=await a.run({action:'sync',root:a.root,preferences:'{"rules":"private"}'},(message,data)=>events.push({message,...data}))
  assert.deepEqual(calls.slice(0,4),['GET','PROPFIND','MKCOL','MKCOL'])
  assert.equal(result.summary.uploaded,1)
  assert.ok(events.every(e=>e.traceId===result.summary.traceId))
  assert.doesNotMatch(JSON.stringify(events),/secret|private|a@test|Authorization/)
  rate()
  await assert.rejects(a.sync(),/繁忙/)
  const {failure}=await a.run({action:'status'})
  assert.equal(failure.http,429)
  assert.equal(failure.stage,'index-read')
  assert.ok(failure.retryAt>Date.now())
})
