import {build} from 'esbuild'
import {mkdtemp,mkdir,rm,readFile,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const root=await mkdtemp(join(tmpdir(),'coach-records-'))
const folder=join(root,'shared')
await mkdir(folder)
async function bundle(names,platform){
  const result=await build({stdin:{contents:names.map(name=>"export * from './src/workspace/"+name+"'").join('\n'),resolveDir:process.cwd()},bundle:true,platform,format:platform==='node'?'esm':'iife',globalName:'coach',write:false})
  return result.outputFiles[0].contents
}
const {archiveDisk,compress}=await import('data:text/javascript;base64,'+Buffer.from(await bundle(['archive-disk'],'node')).toString('base64'))
const script=await bundle(['archive','snapshot','recordings','storage','transport'],'browser')
const server=createServer(async(req,res)=>{
  try{
    const addr=new URL(req.url,'http://localhost')
    if(addr.pathname.endsWith('/capture.js')){
      res.setHeader('content-type','application/javascript')
      res.end(await readFile('src/workspace/capture.js'));return
    }
    if(addr.pathname.endsWith('/start')){res.writeHead(503);res.end('{"error":"offline"}');return}
    if(req.method==='GET'){res.setHeader('content-type','text/html');res.end('<body></body>');return}
    const chunks=[]
    for await(const c of req)chunks.push(c)
    const data=Buffer.concat(chunks)
    const result=addr.pathname.endsWith('/compress-recording')?await compress(data):
      await archiveDisk(async()=>folder,join(root,req.headers.device==='b'?'b':'a'))(addr.searchParams,data)
    res.end(Buffer.isBuffer(result)?result:JSON.stringify(result))
  }catch(e){console.error(e);res.writeHead(400);res.end(JSON.stringify({error:e.message}))}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
let browser
try{
 browser=await chromium.launch({channel:process.env.COACH_BROWSER||'chrome',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
 const page=async device=>{
   const p=await browser.newPage({extraHTTPHeaders:{device}})
   await p.goto('http://127.0.0.1:'+server.address().port)
   await p.addScriptTag({content:Buffer.from(script).toString()})
   return p
 }
 const a=await page('a'),b=await page('b')
 await a.evaluate(async()=>{
   let done,bytes=0,offline=false
   const stopped=new Promise(r=>{done=r})
   const stop=await coach.listen(undefined,{ready(){},pcm(chunk){bytes+=chunk.size},caption(){},error(){offline=true},async stopped(){done()}})
   await new Promise(r=>setTimeout(r,900))
   await stop()
   await stopped
   if(!offline||!bytes)throw Error('offline microphone capture failed')
 })
 const id=await a.evaluate(async()=>{
   const c=window.coach
   const id=crypto.randomUUID()
   const deck=new File(['test'],'slides.pdf'),ref=new File(['private-paper'],'ref.pdf')
   const files=[{kind:'deck',file:deck},{kind:'reference',file:ref}]
   const snapshot=await c.snapshot([{id:'R1',text:'private-paper'}],files,'private-rule')
   const r={id,title:'test',lines:[{text:'hello',id:'one',question:'why',begin:0,end:500,page:1,rules:'private-rule',snapshot:snapshot.sha256}],visits:[{page:1,at:0}],snapshot:snapshot.sha256}
   await Promise.all([c.beginReport(r,files,snapshot),c.beginReport({...r,id:crypto.randomUUID()},files,snapshot)])
   if((await c.read('reports')).length!==2||(await c.recordingUsage()).files!==17)throw Error('transaction or dedup')
   await c.save('rehearsal:object:'+'0'.repeat(64),deck)
   if(await c.cleanRecordingObjects()!==1)throw Error('cleanup')
   const rec=c.recorder(id,e=>{throw e})
   rec.push(new Blob([new Uint8Array(160000)]))
   await rec.preview()
   if((await c.reportAudio(id)).size!==160044)throw Error('partial recovery')
   rec.push(new Blob([new Uint8Array(32000)]))
   if((await rec.finish()).size!==192044||(await c.recordingUsage()).partial!==0)throw Error('finish')
   const old=crypto.randomUUID()
   await c.save(old,{id:old,title:'legacy',lines:[],visits:[]})
   await c.save(old+':deck',deck)
   await c.save('reports',[...await c.read('reports'),{id:old,title:'legacy'}])
   if((await c.syncRecords(true)).failed)throw Error('local migration')
   return id
 })
 assert.deepEqual(await readdir(folder),[])
 await a.evaluate(async root=>{
   await coach.configure(root,true,true)
   const s=await coach.syncRecords(true)
   if(s.failed)throw Error('sync failed '+JSON.stringify(s))
 },folder)
 const recovered=await page('a')
 await recovered.evaluate(async id=>{
   const stats=await coach.syncRecords()
   if(stats.added!==3||stats.failed)throw Error('local recovery failed')
   const snapshot=await coach.read(id+':snapshot')
   const files=await Promise.all(['deck','reference'].map(async kind=>({kind,file:await coach.reportFile(id,kind)})))
   if(!await coach.verifySnapshot(snapshot,files))throw Error('snapshot mismatch')
   if((await coach.reportAudio(id)).size!==192044)throw Error('local WAV missing')
 },id)
 const raw=await readFile(join(folder,'rehearsals/reports',id+'.json'),'utf8')
 assert.doesNotMatch(raw,/private-paper|private-rule/)
 assert.equal((await readdir(join(folder,'rehearsals/objects'))).length,1)
 const stats=await b.evaluate(async ({folder,id})=>{
   await coach.configure(folder,true,false)
   const stats=await coach.syncRecords()
   if(await coach.reportAudio(id))throw Error('audio disabled')
   await coach.configure(folder,true,true)
   await coach.syncRecords()
   if(await coach.read(id+':audio'))throw Error('unexpected duplicate audio blob')
   const f=await coach.reportAudio(id)
   if(!f||f.size>=192044||!f.type.includes('ogg'))throw Error('audio')
   await coach.configure(folder,true,false)
   if(await coach.reportAudio(id))throw Error('disabled shared audio remained readable')
   await coach.configure(folder,true,true)
   await coach.decision(id,'one',true)
   return {...stats,bytes:f.size}
 },{folder,id})
 assert.equal(stats.added,3)
 assert.equal(stats.failed,0)
 assert.equal(await a.evaluate(async id=>{await coach.syncRecords();return (await coach.read(id)).lines[0].resolved},id),true)
 console.log('recordings smoke OK',stats)
}finally{
 await browser?.close()
 server.close()
 await rm(root,{recursive:true,force:true})
}
