import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'

const {outputFiles}=await build({stdin:{contents:[
  "export * from './src/studio/directory'",
  "export * from './src/studio/model'",
  "export * from './src/studio/source'",
  "export * from './src/studio/project-files'",
].join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
globalThis.indexedDB={open:()=>({})} // The storage module initializes on import. No database access in file tests.
const {portableDeck,openDirectory,saveDirectory,lastSourceEdit,projectFiles,blank,authorize}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
function handle(text){
  return {kind:'file',text,mtime:1,reads:0,
    async getFile(){
      const file=new File([this.text],'slides.studio.json',{lastModified:this.mtime})
      const read=file.text.bind(file)
      file.text=()=>{this.reads++;return read()}
      return file
    },
    async createWritable(){
      let staged
      return {write:async data=>{staged=data;this.onWrite?.()},abort:async()=>{this.aborted=true},
        close:async()=>{this.text=staged;this.mtime++}}
    }}
}
const deck={name:'测试',theme:'academic',pages:[blank(),blank()]}
test('JSON sync skips idle reads, detects edits and verifies before replacing',async()=>{
  const root=handle(JSON.stringify(deck))
  const base=await openDirectory(root)
  assert.equal(await openDirectory(root,base),base)
  assert.equal(root.reads,1)
  root.text='{'
  root.mtime++
  await assert.rejects(openDirectory(root,base),/JSON/)
  await assert.rejects(saveDirectory(root,deck,base),/冲突/)
  root.text=base.text
  root.onWrite=()=>{root.text='external'}
  await assert.rejects(saveDirectory(root,deck,base),/冲突/)
  assert.equal(root.text,'external')
  assert.equal(root.aborted,true)
})
test('folder sync follows Markdown and guards against missing stable IDs',async()=>{
  const {text}=await projectFiles({...deck,pages:deck.pages.map(page=>({...page,title:'标题'}))})
  const md=handle(text)
  const root={kind:'directory',async getFileHandle(name){
    if(name==='slides.md')return md
    throw new DOMException('missing','NotFoundError')
  }}
  const base=await openDirectory(root)
  md.text=text.replace('标题','新标题')
  const next=await openDirectory(root,base)
  assert.equal(next.deck.pages[0].title,'新标题')
  md.text=text.replace(/^<!-- page .* -->$/m,'')
  await assert.rejects(openDirectory(root,next))
})
test('restore never prompts without a user gesture',async()=>{
  let count=0
  const root={queryPermission:async()=>'prompt',requestPermission:async()=>{count++;return 'granted'}}
  assert.equal(await authorize(root),false)
  assert.equal(count,0)
  assert.equal(await authorize(root,true),true)
})
test('JSON round trip preserves IDs and assets and follows last changed slide',async()=>{
  const root=handle(process.env.COACH_SYNC_FIXTURE?await readFile(process.env.COACH_SYNC_FIXTURE,'utf8'):JSON.stringify(deck))
  const base=await openDirectory(root)
  const index=process.env.COACH_SYNC_FIXTURE?17:1
  const data=JSON.parse(root.text)
  data.pages[index].title='外部编辑'
  root.text=JSON.stringify(data);root.mtime++
  const next=await openDirectory(root,base)
  assert.equal(lastSourceEdit(base.deck,next.deck),data.pages[index].id)
  const saved=await saveDirectory(root,{...next.deck,name:'本机修改'},next)
  assert.equal(await openDirectory(root,saved,true),saved)
  const result=(await openDirectory(root)).deck
  assert.equal(result.name,'本机修改')
  assert.deepEqual(result.pages,next.deck.pages)
  assert.ok(JSON.stringify(result.assets)===JSON.stringify(base.deck.assets))
})
test('asset-only edits follow the last page using that asset',()=>{
  const pages=[{id:'a',course:{images:[{ref:'fig'}]}},{id:'b'}]
  assert.equal(lastSourceEdit({pages,assets:{fig:{data:'old'}}},{pages,assets:{fig:{data:'new'}}}),'a')
})

test('portable folder rebuilds a project from relative assets without the original database',async()=>{
  const raw=structuredClone(deck)
  raw.projectId=crypto.randomUUID()
  raw.pages[0].picture={data:'assets/photo.png',ratio:1}
  const root={getFileHandle:async name=>{
    if(name==='slides.studio.json')return handle(JSON.stringify(raw))
    throw new DOMException('missing','NotFoundError')
  },getDirectoryHandle:async()=>({getFileHandle:async name=>{
    assert.equal(name,'photo.png')
    return handle('abc')
  }})}
  const rebuilt=await portableDeck(root)
  assert.equal(rebuilt.pages[0].picture.data,'data:image/png;base64,YWJj')
  raw.pages[0].picture.data='assets/../photo.png'
  await assert.rejects(portableDeck(root),/路径/)
})
