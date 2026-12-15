import {assetPath,imageLimits} from './media'
import {CoachError} from '../issues'
import {createDeck,type Creation} from './batch'
import type {AgentIdentity} from '../workspace/session-id'

type Target=object
export type WorkspaceFiles={
  workingDirectory:{ensure(agent:AgentIdentity,signal:AbortSignal):Promise<string>}
  fs:{
    resolve(path:string,options:{cwd:string;signal:AbortSignal}):Promise<Target>
    contains(parent:Target,child:Target):boolean
    stat(target:Target,signal:AbortSignal):Promise<{type:string}|undefined>
    readBytes(target:Target,signal:AbortSignal,maxBytes:number):Promise<Uint8Array>
  }
}

async function reader(context:WorkspaceFiles,agent:AgentIdentity,signal:AbortSignal,directory:string){
  if(typeof directory!=='string'||!directory||directory.length>512||
    directory!=='.'&&directory.split('/').some(part=>!part||part.startsWith('.')||/[:\\%?#\x00-\x1f]/.test(part)))
    throw Error('请指定会话工作区内的相对目录')
  const {fs,workingDirectory}=context
  const cwd=await workingDirectory.ensure(agent,signal)
  const options={cwd,signal}
  const root=await fs.resolve('.',options)
  const parts=directory==='.'?[]:directory.split('/')
  const folder=parts.pop()??''
  async function read(path:string,limit:number,optional=false){
    signal.throwIfAborted()
    const target=await fs.resolve([...parts,path].join('/'),options)
    if(!fs.contains(root,target))throw Error('素材越出会话工作区')
    const info=await fs.stat(target,signal)
    if(optional&&!info)return
    if(info?.type!=='file')throw new CoachError('ASSET_NOT_FOUND','请核对课程目录内的源稿和配图',{field:'directory'})
    const bytes=await fs.readBytes(target,signal,limit)
    if(bytes.length>limit)throw new CoachError('ASSET_TOO_LARGE','课程文件过大',{actual:bytes.length,allowed:[0,limit]})
    return Buffer.from(bytes)
  }
  return {folder,read}
}
export async function fromWorkspace(context:WorkspaceFiles,agent:AgentIdentity,signal:AbortSignal,input:Creation&{directory:string}){
  const {directory,...data}=input
  const {folder,read}=await reader(context,agent,signal,directory)
  if(!data.markdown&&!data.pages){
    const prefix=folder?folder+'/':''
    data.markdown=(await read(prefix+'slides.md',2e6))!.toString('utf8')
    data.script=(await read(prefix+'script.md',2e6,true))?.toString('utf8')
  }
  const deck=createDeck(data)
  return {deck,media:await readMedia({folder,read},imageLimits(deck).keys())}
}
export async function batchMedia(context:WorkspaceFiles,agent:AgentIdentity,signal:AbortSignal,directory:string,refs:Set<string>){
  return readMedia(await reader(context,agent,signal,directory),refs)
}
async function readMedia({folder,read}:Awaited<ReturnType<typeof reader>>,refs:Iterable<string>){
  const media:Record<string,string>=Object.create(null)
  let bytes=0
  for(const ref of refs){
    const path=assetPath(folder,ref)
    if(!path)throw new CoachError('ASSET_UNSUPPORTED','配图仅限课程或共享 assets、practice 目录下的 PNG、JPEG、SVG、MP3、MP4',{field:'ref'})
    const file=(await read(path,/\.mp[34]$/i.test(path)?18e6:12*1024*1024))!
    bytes+=file.length
    if(bytes>64*1024*1024)throw Error('原图合计超过 64 MiB，请缩小后提交')
    media[ref]=file.toString('base64')
  }
  return media
}
