import {createHash,randomUUID} from 'node:crypto'
import {watch,type FSWatcher} from 'node:fs'
import {link,lstat,mkdir,readFile,readdir,rename,rm,writeFile,realpath} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join,isAbsolute} from 'node:path'

const limit=40*1024*1024
const digest=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex')
const formats:Record<string,string>={'image/gif':'gif','image/png':'png','image/jpeg':'jpg','image/svg+xml':'svg','audio/mpeg':'mp3','video/mp4':'mp4'}
const missing=(e:unknown)=>(e as NodeJS.ErrnoException).code==='ENOENT'
async function checked(path:string,folder=false){
  const stat=await lstat(path)
  if(folder?!stat.isDirectory():!stat.isFile()||stat.nlink!==1||stat.size>limit)throw Error('源稿路径无效、为链接或文件过大')
  return stat
}
async function atomic(path:string,data:string,verify?:()=>Promise<void>){
  const temp=path+'.'+randomUUID()+'.tmp'
  try{
    await writeFile(temp,data,{flag:'wx',mode:0o600})
    await verify?.()
    await rename(temp,path)
  }finally{await rm(temp,{force:true})}
}
async function publish(path:string,bytes:Buffer|string){
  const temp=path+'.'+randomUUID()+'.tmp'
  try{
    await writeFile(temp,bytes,{flag:'wx',mode:0o600})
    await link(temp,path)
  }finally{await rm(temp,{force:true})}
}
type Picture={data:string}
function pictures(deck:{pages:{picture?:Picture}[];assets?:Record<string,Picture>}){
  if(!Array.isArray(deck?.pages)||!deck.pages.length||deck.pages.length>100)throw Error('项目格式无效')
  return [...Object.values(deck.assets??{}),...deck.pages.flatMap(page=>page.picture?[page.picture]:[])]
}
type Media=Map<string,{path:string;size:number}>
async function serialize(dir:string,text:string,id:string,media?:Media){
  if(typeof text!=='string'||Buffer.byteLength(text)>limit)throw Error('源稿超过 40 MiB')
  const deck=JSON.parse(text)
  deck.projectId=id
  const assets=join(dir,'assets')
  await checked(assets,true)
  let expanded=Buffer.byteLength(text)
  for(const pic of pictures(deck)){
    if(media&&typeof pic.data==='string'&&pic.data.startsWith('studio:asset:')){
      const stored=media.get(pic.data)
      if(!stored)throw Error('素材已变化，请重新读取源稿')
      expanded+=stored.size-pic.data.length
      if(expanded>limit)throw Error('源稿及素材超过 40 MiB')
      pic.data=stored.path
      continue
    }
    const match=/^data:([^;]+);base64,/.exec(pic.data)
    if(!match||!Object.hasOwn(formats,match[1]))throw Error('素材格式无效')
    const bytes=Buffer.from(pic.data.slice(match[0].length),'base64')
    if(media&&bytes.toString('base64')!==pic.data.slice(match[0].length))throw Error('素材编码无效')
    const name=digest(bytes)+'.'+formats[match[1]]
    const file=join(assets,name)
    try{await checked(file)}catch(e){
      if(!missing(e))throw e
      await publish(file,bytes)
      pic.data='assets/'+name
      continue
    }
    if(!(await readFile(file)).equals(bytes))throw Error('同名素材已变化，请核对源稿')
    pic.data='assets/'+name
  }
  return JSON.stringify(deck,null,2)+'\n'
}
const source='slides.studio.json'
// fs.watch can coalesce or miss a write just after subscription. Double-check
// the manifest on cache hits without reopening every embedded audio/video file.
async function manifestVersion(dir:string){
  await checked(dir,true)
  const stat=await lstat(join(dir,source),{bigint:true})
  if(!stat.isFile()||stat.nlink!==1n||stat.size>limit)throw Error('源稿路径无效、为链接或文件过大')
  return [stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':')
}
async function snapshot(dir:string,id:string,hydrate=true,media?:Media){
  await checked(dir,true)
  const file=join(dir,source)
  if((await readdir(dir)).some(n=>n!==source&&/slides.*(?:冲突|conflict).*\.json$/i.test(n)))
    throw Error('检测到同步冲突副本，已暂停写入')
  await checked(file)
  const raw=await readFile(file,'utf8')
  const deck=JSON.parse(raw)
  if(deck.projectId!==id)throw Error('源稿项目 ID 不匹配')
  let total=Buffer.byteLength(raw)
  const hash=createHash('sha256').update(raw)
  let portable=true
  for(const pic of pictures(deck)){
    if(typeof pic.data!=='string')throw Error('素材格式错误')
    if(pic.data.startsWith('data:')){portable=false;continue}
    const match=/^assets\/[\p{L}\d_. -]+\.(png|gif|jpg|svg|mp3|mp4)$/u.exec(pic.data)
    if(!match)throw Error('素材必须位于本项目 assets 目录')
    await checked(join(dir,'assets'),true)
    const path=join(dir,pic.data)
    const stat=await checked(path)
    total+=4*Math.ceil(stat.size/3)
    if(total>limit)throw Error('源稿及素材超过 40 MiB')
    const bytes=await readFile(path)
    const named=/^assets\/([a-f0-9]{64})\./.exec(pic.data)
    const hashValue=digest(bytes)
    if(named&&hashValue!==named[1])throw Error('素材内容与文件名不符')
    hash.update(hashValue)
    if(!named)portable=false
    if(hydrate){
      const data='data:'+Object.keys(formats).find(m=>formats[m]===match[1])+';base64,'+bytes.toString('base64')
      if(named&&media)media.set('studio:asset:'+digest(data),{path:pic.data,size:data.length})
      pic.data=data
    }
  }
  return {text:hydrate?JSON.stringify(deck):'',raw,portable,stamp:hash.digest('hex')}
}
type Request={refs?:boolean;localOnly?:boolean;previous?:string;action:string;id:string;path:string;text:string;stamp:string;format:string;data:string}
export async function artifactRoot(home:string,dir:string,id:string){
  const flag=join(home,'talk-lab','project-links','local-artifacts')
  try{await checked(flag)}catch(e){if(missing(e))return dir;throw e}
  const root=join(home,'talk-lab','local-artifacts')
  await mkdir(root,{recursive:true})
  await checked(root,true)
  const folder=join(root,id)
  await mkdir(folder,{recursive:true})
  await checked(folder,true)
  return folder
}
export function projectDisk(home=process.env.DSH_HOME||join(homedir(),'.dsh')){
  const state=join(home,'talk-lab','project-links')
  const config=join(state,'default.txt')
  const watches=new Map<string,{handles:FSWatcher[];stamp:string;at:number;manifest:string}>()
  function drop(id:string){
    watches.get(id)?.handles.forEach(handle=>handle.close())
    watches.delete(id)
  }
  async function location(){
    try{return await readFile(config,'utf8')}catch(e){if(!missing(e))throw e}
    return join(home,'talk-lab','projects')
  }
  const duplicates=new Set<string>()
  async function discover(){
    const root=await location()
    const results:{id:string;path:string}[]=[]
    try{await checked(root,true)}catch(e){if(missing(e))return results;throw e}
    for(const item of await readdir(root,{withFileTypes:true})){
      if(!item.isDirectory())continue
      const path=join(root,item.name),file=join(path,source)
      try{
        await checked(path,true)
        await checked(file)
        const id=JSON.parse(await readFile(file,'utf8')).projectId
        if(typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))results.push({id,path})
      }catch{/* A partially downloaded directory is retried on the next scan. */}
    }
    duplicates.clear()
    const ids=new Set<string>()
    for(const {id} of results){
      if(ids.has(id))duplicates.add(id)
      ids.add(id)
    }
    return results
  }
  async function run({action,id,path,text,stamp,format,data,localOnly,previous,refs}:Request){
    await mkdir(state,{recursive:true})
    if(action==='example'){
      const folder=join(home,'talk-lab','examples')
      if(id!==undefined&&(typeof id!=='string'||!/^[a-z0-9-]{1,64}$/.test(id)))throw Error('无效的案例编号')
      const file=join(folder,id?id+'.studio.json':'index.json')
      try{
        await checked(folder,true)
        await checked(file)
        return {text:await readFile(file,'utf8')}
      }catch(error){if(!id&&missing(error))return {};throw error}
    }
    if(action==='discover')return {projects:await discover()}
    const flag=join(state,'local-artifacts')
    if(action==='artifacts'){
      if(localOnly===true)await atomic(flag,'1')
      else if(localOnly===false)await rm(flag,{force:true})
      else throw Error('无效的存储设置')
    }
    if(action==='settings'||action==='artifacts'){
      const result={path:await location()}
      try{await checked(flag);return {...result,localOnly:true,output:join(home,'talk-lab','local-artifacts')}}
      catch(e){if(!missing(e))throw e;return result}
    }
    if(action==='configure'){
      if(typeof path!=='string'||!isAbsolute(path)||/^[/\\]{2}/.test(path))throw Error('请选择本机已有目录的绝对路径')
      await checked(path,true)
      const root=await realpath(path)
      await atomic(config,root)
      return {path:root}
    }
    if(typeof id!=='string'||!/^([a-f0-9]{8}-)([a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))throw Error('项目 ID 无效')
    const link=join(state,id+'.txt')
    if(action==='locate'){
      try{return {path:await readFile(link,'utf8')}}catch(e){if(missing(e))return {};throw e}
    }
    if(action==='create'){
      try{await lstat(link);throw Error('项目已有目录，请重新连接')}catch(e){if(!missing(e))throw e}
      const root=await location()
      await mkdir(root,{recursive:true})
      await checked(root,true)
      const title=String(JSON.parse(text).name??'').normalize('NFC').replace(/[^\p{L}\d_ -]/gu,'').trim().slice(0,50)||'未命名'
      const dir=join(root,title+'-'+id.slice(0,8))
      await mkdir(dir)
      await mkdir(join(dir,'assets'))
      const output=await artifactRoot(home,dir,id)
      for(const folder of ['.history','dist'])await mkdir(join(output,folder),{recursive:true})
      await publish(join(dir,source),await serialize(dir,text,id))
      const result=await snapshot(dir,id,false)
      await writeFile(link,dir,{flag:'wx',mode:0o600})
      return {path:dir,stamp:result.stamp,refs:result.portable}
    }
    if(action==='rebind'){
      const matches=(await discover()).filter(item=>item.id===id)
      if(matches.length!==1||matches[0].path!==path)throw Error('目录已变化或有重复项目，请重新扫描')
      const current=await snapshot(path,id)
      if(!previous||previous===path)throw Error('请重新确认原目录')
      if(await readFile(link,'utf8')!==previous)throw Error('目录已变化，请重新扫描')
      try{await lstat(previous);throw Error('原目录仍存在，请先核对并移走旧副本')}catch(e){if(!missing(e))throw e}
      await atomic(link,path,async()=>{
        if(await readFile(link,'utf8')!==previous||(await snapshot(path,id)).stamp!==current.stamp)throw Error('目录已变化，请重新扫描')
      })
      drop(id)
      return {path,stamp:current.stamp}
    }
    if(action==='adopt'){
      const candidates=(await discover()).filter(item=>item.id===id)
      if(candidates.length!==1)throw Error('项目不存在或有同 ID 副本')
      const dir=candidates[0].path
      const current=await snapshot(dir,id)
      await mkdir(join(dir,'assets'),{recursive:true})
      await checked(join(dir,'assets'),true)
      try{await writeFile(link,dir,{flag:'wx',mode:0o600})}catch(e){
        if((e as NodeJS.ErrnoException).code!=='EEXIST'||await readFile(link,'utf8')!==dir)throw Error('项目已关联其他目录')
      }
      return {path:dir,text:current.text,stamp:current.stamp}
    }
    const dir=await readFile(link,'utf8')
    if(action==='read'){
      const cached=watches.get(id)
      const manifest=await manifestVersion(dir)
      if(cached&&watches.get(id)===cached&&stamp&&cached.stamp===stamp&&cached.manifest===manifest&&Date.now()-cached.at<15000)return {stamp}
      drop(id)
      await checked(dir,true);await checked(join(dir,'assets'),true)
      const entry={handles:[] as FSWatcher[],stamp:'',at:Date.now(),manifest}
      if(watches.size>=16)drop(watches.keys().next().value!)
      watches.set(id,entry)
      try{
        for(const folder of [dir,join(dir,'assets')]){
          const invalidate=()=>{if(watches.get(id)===entry)drop(id)}
          entry.handles.push(watch(folder,{persistent:false},invalidate).on('error',invalidate))
        }
      }catch{drop(id)}
      const next=await snapshot(dir,id)
      entry.stamp=next.stamp
      return {path:dir,stamp:next.stamp,text:next.stamp===stamp?undefined:next.text,refs:next.portable}
    }
    // Accept references only to content-addressed files in the verified base snapshot.
    const media=action==='write'&&refs===true?new Map<string,{path:string;size:number}>():undefined
    const verify=async(hydrate=false)=>{
      const current=await snapshot(dir,id,hydrate,media)
      if(!stamp||current.stamp!==stamp)throw Error('文件与本地修改冲突，已暂停写入')
      return current
    }
    const before=await verify(action==='write')
    if(action==='export'){
      if(!['pdf','pptx'].includes(format)||typeof data!=='string')throw Error('导出格式无效')
      const bytes=Buffer.from(data,'base64')
      if(!bytes.subarray(0,format==='pdf'?5:2).equals(Buffer.from(format==='pdf'?'%PDF-':'PK')))throw Error('导出内容无效')
      const output=await artifactRoot(home,dir,id)
      await mkdir(join(output,'dist'),{recursive:true})
      await checked(join(output,'dist'),true)
      const file='dist/'+randomUUID()+'.'+format
      await writeFile(join(output,file),bytes,{flag:'wx'})
      return {file:output===dir?file:join(output,file)}
    }
    if(action!=='write')throw Error('不支持的项目操作')
    await discover()
    if((await location())===join(dir,'..')&&duplicates.has(id))
      throw Error('存在同 ID 的项目副本，已暂停写入')
    const raw=await serialize(dir,text,id,media)
    if(raw===await readFile(join(dir,source),'utf8')){
      await verify()
      return media?{stamp,refs:true}:{text:before.text,stamp}
    }
    const history=join(await artifactRoot(home,dir,id),'.history')
    await mkdir(history,{recursive:true})
    await checked(history,true)
    const name=Date.now()+'-'+randomUUID()+'.json'
    await writeFile(join(history,name),before.portable?before.raw:await serialize(dir,before.text,id),{flag:'wx'})
    await atomic(join(dir,source),raw,async()=>{await verify()})
    drop(id)
    const result=await snapshot(dir,id,!media)
    if(result.raw!==raw)throw Error('文件再次变化，请核对')
    const older=(await readdir(history)).filter(n=>/^\d{13}-[a-f0-9-]{36}\.json$/.test(n)).sort().slice(0,-20)
    for(const n of older)await rm(join(history,n),{force:true}).catch(()=>{})
    return media?{stamp:result.stamp,refs:true}:{stamp:result.stamp,text:result.text}
  }
  let pending=Promise.resolve()
  return {location,run(input:Request){
    const job=pending.then(()=>run(input))
    pending=job.then(()=>{},()=>{})
    return job
  },close(){for(const id of watches.keys())drop(id)}}
}
