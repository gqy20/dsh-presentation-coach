import {parseMarkdown,type Deck} from './model'
import {attachImages} from './actions'
import {imageLimits} from './media'
import {projectFiles,marker,ignores} from './project-files'

type Root=FileSystemDirectoryHandle
export type Directory={root:Root;deck:Deck;text:string;stamp:string}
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
    if(!/^assets\/[\w\p{L} .-]+\.(?:png|jpe?g|svg|mp4|mp3)$/iu.test(ref))throw Error('仅支持 assets/ 下的本地素材')
    const file=await lookup(await root.getDirectoryHandle('assets'),ref.slice(7))
    if(!file)throw Error('缺少素材：'+ref)
    files.set(ref,file)
  }
  const stamp=JSON.stringify([...files].map(([ref,file])=>[ref,file.size,file.lastModified]))
  return {files,stamp}
}
export async function openDirectory(root:Root,base?:Directory):Promise<Directory>{
  const text=await sourceText(root)
  if(!text?.startsWith(marker)||await lookup(root,'script.md'))throw Error('请选择插件生成的源稿目录。旧稿请先导入，再另存到空目录')
  const deck=parseMarkdown(text)
  const ids=Array.from(text.matchAll(/^<!-- page ([\w-]+) [^\r\n]+ -->$/gm),match=>match[1])
  if(deck.pages.length!==ids.length||deck.pages.some((page,index)=>page.id!==ids[index]))throw Error('缺少稳定片号，暂停同步')
  const {files,stamp}=await inputs(root,deck)
  if(base&&text===base.text&&stamp===base.stamp)return base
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
export async function saveDirectory(root:Root,deck:Deck,base?:Directory,valid=()=>true):Promise<Directory>{
  const {files,text}=await projectFiles(deck)
  const previous=base&&parseMarkdown(base.text)
  const known=previous&&imageLimits(previous)
  const conflict=()=>{throw Error('文件与本地修改冲突，已暂停写入')}
  async function check(created=false){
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
export async function gitHead(root:Root){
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
