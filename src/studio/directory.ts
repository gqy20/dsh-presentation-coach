import {sameDeck} from '../workspace/formats'
import {api} from '../workspace/transport'
import {parseBackup,parseMarkdown,type Deck} from './model'
import {attachImages} from './actions'
import {imageLimits} from './media'
import {assetId,mapPictures} from './assets'
import {projectFiles,marker,ignores} from './project-files'

type Root=FileSystemDirectoryHandle
export type ManagedRoot={kind:'managed';name:string;id:string}
export type SourceRoot=Root|FileSystemFileHandle|ManagedRoot
export async function createManaged(id:string,deck:Deck):Promise<Directory>{
  const text=JSON.stringify(deck)
  parseBackup(text)
  const {path,stamp,refs}=await api('project-disk',{action:'create',id,text})
  return {root:{kind:'managed',name:path,id},deck,text,stamp,refs}
}
export type Directory={root:SourceRoot;deck:Deck;text:string;stamp:string;refresh?:boolean;refs?:boolean}
async function compactSource(deck:Deck,base:Deck){
  const sources=new Map<string,string>()
  const pictures=[...Object.values(base.assets??{}),...base.pages.flatMap(p=>p.picture?[p.picture]:[])]
  await Promise.all(pictures.map(async pic=>sources.set(pic.data,'studio:asset:'+await assetId(pic))))
  return JSON.stringify(mapPictures(deck,pic=>({...pic,data:sources.get(pic.data)??pic.data})))
}
export async function pickRoot(){
  const picker=(window as Window&{showDirectoryPicker?:(options:{mode:'readwrite'})=>Promise<Root>}).showDirectoryPicker
  if(!picker)throw Error('此宿主不支持目录写入，请在 Chrome 或 Edge 的 DSH Web 打开，或导出源稿包')
  return picker.call(window,{mode:'readwrite'})
}
async function lookup(root:Root,name:string){
  try{return await (await root.getFileHandle(name)).getFile()}
  catch(error){if(error instanceof DOMException&&error.name==='NotFoundError')return;throw error}
}
async function sourceText(root:Root){
  const file=await lookup(root,'slides.md')
  if(!file)return
  if(file.size>2e6)throw Error('源稿超过 2 MB')
  return file.text()
}
async function inputs(root:Root,deck:Deck){
  const files=new Map<string,File>()
  for(const ref of imageLimits(deck).keys()){
    if(!/^assets\/[\w\p{L} .-]+\.(?:png|gif|jpe?g|svg|mp4|mp3)$/iu.test(ref))throw Error('仅支持 assets/ 下的本地素材')
    const file=await lookup(await root.getDirectoryHandle('assets'),ref.slice(7))
    if(!file)throw Error('缺少素材：'+ref)
    files.set(ref,file)
  }
  const stamp=JSON.stringify([...files].map(([ref,file])=>[ref,file.size,file.lastModified]))
  return {files,stamp}
}
// Portable managed folders can be recovered without the original host registry.
export async function portableDeck(root:Root):Promise<Deck|undefined>{
  const file=await lookup(root,'slides.studio.json')
  if(!file)return
  if(await lookup(root,'slides.md'))throw Error('目录有两份源稿，请分别放置')
  if(file.size>40*1024*1024)throw Error('项目过大')
  const deck=JSON.parse(await file.text())
  if(!deck.projectId||!Array.isArray(deck.pages))throw Error('请选择托管项目目录')
  const types:Record<string,string>={gif:'image/gif',png:'image/png',jpg:'image/jpeg',svg:'image/svg+xml',mp3:'audio/mpeg',mp4:'video/mp4'}
  let bytes=file.size
  for(const pic of [...Object.values(deck.assets??{}),...deck.pages.map((p:{picture?:unknown})=>p.picture).filter(Boolean)]){
    if(typeof pic.data!=='string')throw Error('素材格式错误')
    if(pic.data.startsWith('data:'))continue
    const match=/^assets\/([\p{L}\d_. -]+\.(png|gif|jpg|svg|mp3|mp4))$/u.exec(pic.data)
    if(!match)throw Error('无效的素材路径')
    const image=await lookup(await root.getDirectoryHandle('assets'),match[1])
    if(!image)throw Error('缺少素材：'+match[1])
    bytes+=4*Math.ceil(image.size/3)
    if(bytes>40*1024*1024)throw Error('项目过大')
    const data=new Uint8Array(await image.arrayBuffer())
    let binary=''
    for(let i=0;i<data.length;i+=8192)binary+=String.fromCharCode(...data.subarray(i,i+8192))
    pic.data='data:'+types[match[2]]+';base64,'+btoa(binary)
  }
  return parseBackup(JSON.stringify(deck))
}
export async function pickJson(){
  const picker=(window as Window&{showOpenFilePicker?:(options:object)=>Promise<FileSystemFileHandle[]>}).showOpenFilePicker
  if(!picker)throw Error('当前宿主不支持文件关联，请使用 Chrome 或 Edge 的 DSH Web')
  const [file]=await picker.call(window,{types:[{description:'项目 JSON',accept:{'application/json':['.json']}}]})
  if(!/\.json$/i.test(file.name))throw Error('请选择项目 JSON')
  return file
}
export async function authorize(root:SourceRoot,interactive=false){
  if(root.kind==='managed')return true
  const handle=root as SourceRoot&Record<'queryPermission'|'requestPermission',(options:object)=>Promise<PermissionState>>
  const options={mode:'readwrite'}
  if(await handle.queryPermission(options)==='granted')return true
  return interactive&&await handle.requestPermission(options)==='granted'
}
const fileStamp=(file:File)=>file.size+':'+file.lastModified
async function jsonFile(root:FileSystemFileHandle){
  const file=await root.getFile()
  if(file.size>40*1024*1024)throw Error('项目超过 40 MiB')
  return file
}
export async function openDirectory(root:SourceRoot,base?:Directory,verify=false):Promise<Directory>{
  if(root.kind==='managed'){
    const {stamp,text,refs}=await api('project-disk',{action:'read',id:root.id,stamp:verify||base?.refresh?undefined:base?.stamp})
    if(base&&!base.refresh&&stamp===base.stamp)return base
    return {root,stamp,text,refs,deck:parseBackup(text)}
  }
  if(root.kind==='file'){
    const file=await jsonFile(root)
    const stamp=fileStamp(file)
    if(!verify&&!base?.refresh&&base?.stamp===stamp)return base
    const text=await file.text()
    if(!base?.refresh&&base?.text===text&&base.stamp===stamp)return base
    let deck:Deck
    try{if(JSON.parse(text)?.projectId)throw Error('托管源稿请通过项目目录恢复');deck=parseBackup(text)}catch(e){if(e instanceof SyntaxError)throw Error('JSON 尚未写完或格式错误');throw e}
    if(fileStamp(await jsonFile(root))!==stamp)throw Error('源稿正在更新')
    return {root,deck,text,stamp}
  }
  const text=await sourceText(root)
  if(!text?.startsWith(marker)||await lookup(root,'script.md'))throw Error('请选择插件生成的源稿目录。旧稿请先导入，再另存到空目录')
  const deck=parseMarkdown(text)
  const ids=Array.from(text.matchAll(/^<!-- page ([\w-]+) [^\r\n]+ -->$/gm),match=>match[1])
  if(deck.pages.length!==ids.length||deck.pages.some((page,index)=>page.id!==ids[index]))throw Error('缺少稳定片号，暂停同步')
  const {files,stamp}=await inputs(root,deck)
  if(base&&!base.refresh&&text===base.text&&stamp===base.stamp)return base
  const hydrated=await attachImages(deck,ref=>files.get(ref),true)
  if(await sourceText(root)!==text||(await inputs(root,deck)).stamp!==stamp)throw Error('源稿正在更新，请稍后重试')
  return {root,text,stamp,deck:hydrated}
}
async function write(root:Root,name:string,data:Blob|string,check:()=>Promise<void>){
  const file=await root.getFileHandle(name,{create:true})
  const stream=await file.createWritable({mode:'exclusive'} as FileSystemCreateWritableOptions)
  try{await stream.write(data);await check();await stream.close()}
  catch(error){await stream.abort().catch(()=>{});throw error}
}
export async function saveDirectory(root:SourceRoot,deck:Deck,base?:Directory,valid=()=>true):Promise<Directory>{
  if(base?.refresh)throw Error('源稿尚未核对，已暂停写入')
  if(root.kind==='managed'){
    if(!base||base.root!==root||!valid())throw Error('源稿关联已变化')
    const text=JSON.stringify(deck)
    const expected=parseBackup(text)
    const payload=base.refs?await compactSource(deck,base.deck):text
    if(!valid())throw Error('源稿关联已变化')
    const result=await api('project-disk',{action:'write',id:root.id,text:payload,stamp:base.stamp,refs:base.refs})
    // A compact response means the host compared the saved JSON and verified all media bytes.
    if(!result.refs&&!sameDeck(parseBackup(result.text),expected))throw Error('文件再次变化，请核对')
    return {root,deck,text,stamp:result.stamp,refs:result.refs}
  }
  if(root.kind==='file'){
    if(!base||base.root!==root)throw Error('请先关联项目 JSON')
    const text=JSON.stringify(deck,null,2)+'\n'
    if(new Blob([text]).size>40*1024*1024)throw Error('项目超过 40 MiB')
    parseBackup(text)
    const check=async()=>{
      if((await (await jsonFile(root)).text())!==base.text||!valid())throw Error('文件与本地修改冲突，已暂停写入')
    }
    await check()
    const stream=await root.createWritable({mode:'exclusive'} as FileSystemCreateWritableOptions)
    try{await stream.write(text);await check();await stream.close()}
    catch(error){await stream.abort().catch(()=>{});throw error}
    const file=await jsonFile(root)
    if(await file.text()!==text)throw Error('文件再次变化，请核对')
    return {root,deck,text,stamp:fileStamp(file)}
  }
  const {files,text}=await projectFiles(deck)
  const previous=base&&parseMarkdown(base.text)
  const known=previous&&imageLimits(previous)
  const conflict=()=>{throw Error('文件与本地修改冲突，已暂停写入')}
  const check=async(created=false)=>{
    const current=await sourceText(root)
    if(!valid()||current!==(base?.text??(created?'':undefined))||await lookup(root,'script.md'))conflict()
    if(base&&previous&&(await inputs(root,previous)).stamp!==base.stamp)conflict()
  }
  await check()
  if(!base&&!await lookup(root,'.gitignore'))await write(root,'.gitignore',ignores,async()=>{
    if((await lookup(root,'.gitignore'))?.size!==0)conflict()
  })
  if(files.size){
    const folder=await root.getDirectoryHandle('assets',{create:true})
    for(const [path,data] of files){
      if(known?.has(path))continue
      const name=path.slice(7)
      const existing=await lookup(folder,name)
      const bytes=Uint8Array.from(atob(data.split(',')[1]),char=>char.charCodeAt(0))
      if(existing){
        if(existing.size!==bytes.length||!(new Uint8Array(await existing.arrayBuffer())).every((byte,index)=>bytes[index]===byte))conflict()
      }else await write(folder,name,new Blob([bytes]),async()=>{if((await lookup(folder,name))?.size!==0)conflict()})
    }
  }
  const parsed=parseMarkdown(text)
  const {stamp}=await inputs(root,parsed)
  await check()
  await write(root,'slides.md',text,async()=>{
    await check(true)
    if((await inputs(root,parsed)).stamp!==stamp||!valid())conflict()
  })
  return {root,deck,text,stamp}
}
export async function outputFiles(directory:Directory,files:File[]){
  if(directory.root.kind==='managed'){
    const paths:string[]=[]
    for(const file of files){
      const data=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader()
        reader.onload=()=>resolve(String(reader.result).split(',')[1])
        reader.onerror=()=>reject(reader.error)
        reader.readAsDataURL(file)
      })
      const result=await api('project-disk',{action:'export',id:directory.root.id,stamp:directory.stamp,
        format:file.name.endsWith('.pdf')?'pdf':'pptx',data})
      paths.push(result.file)
    }
    return paths
  }
  if(directory.root.kind==='file')throw Error('请选择源稿目录')
  const folder=await directory.root.getDirectoryHandle('dist',{create:true})
  const id=crypto.randomUUID()
  const paths:string[]=[]
  for(const file of files){
    const name=id+(file.name.endsWith('.pdf')?'.pdf':'.pptx')
    await write(folder,name,file,async()=>{if((await lookup(folder,name))?.size!==0)throw Error('导出文件已存在')})
    paths.push('dist/'+name)
  }
  return paths
}
export async function gitHead(root:SourceRoot){
  if(root.kind!=='directory')throw Error('仅目录支持 Git')
  const git=await root.getDirectoryHandle('.git')
  const head=(await (await lookup(git,'HEAD'))?.text())?.trim()
  if(!head)throw Error('未找到 Git HEAD')
  if(/^[a-f0-9]{40,64}$/.test(head))return head.slice(0,10)
  if(!/^ref: refs\/heads\/[\w./-]+$/.test(head))throw Error('不支持此 Git 引用')
  const parts=head.slice(5).split('/')
  let folder=git
  for(const segment of parts.slice(0,-1))folder=await folder.getDirectoryHandle(segment)
  const hash=(await (await lookup(folder,parts.at(-1)!))?.text())?.trim()
  return head.slice(16)+(hash&&/^[a-f0-9]{40,64}$/.test(hash)?' · '+hash.slice(0,10):'')
}
