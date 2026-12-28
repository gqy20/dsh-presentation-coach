import {artifactRoot} from './project-disk'
import {parseBackup} from '../studio/model'
import {createHash,randomUUID} from 'node:crypto'
import {basename,dirname,join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {link,mkdir,readFile,readdir,lstat,rename,writeFile,rm} from 'node:fs/promises'

const base='https://dav.jianguoyun.com/dav/'
const ref='PRESENTATION_COACH_JIANGUOYUN'
const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex')
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const hash=/^[a-f0-9]{64}$/
const limit=256*1024*1024
const missing=(e:unknown)=>(e as NodeJS.ErrnoException).code==='ENOENT'
type Credentials={resolve(key:string):Promise<{value:string}|undefined>;set(key:string,value:string):Promise<void>;unset(key:string):Promise<void>}
type Range='project'|'library'|'personal'
type Config={range:Range;selective?:boolean;account:string;password:string;folder:string;root:string;personal:boolean;auto:boolean}
type Input={action:string;automatic?:boolean;range?:Range;project?:string;selective?:boolean;pull?:string;compare?:string;accept?:string;account?:string;password?:string;folder?:string;root?:string;personal?:boolean;auto?:boolean;preferences?:string}
type Failure={at:number;traceId:string;stage:string;code:string;http?:number;retryAt?:number}
type Log=(message:string,fields:Record<string,unknown>)=>void
type Stats={summary?:{traceId:string;uploaded:number;downloaded:number;reused:number;durationMs:number};failure?:Failure;last?:number;upload:number;download:number;size:number}
type State=Stats&{projects?:Record<string,Stats&{dir?:string}>;retryAt?:number;available?:string[];staged?:Record<string,number>;heads:Record<string,string>;conflicts:string[]}
type Index={version:1;heads:Record<string,string>;objects:Record<string,number>}
const empty=():State=>({heads:{},upload:0,download:0,size:0,conflicts:[]})
const projectKey=(s:string)=>s.startsWith('project/')&&uuid.test(s.slice(8))
const archiveKey=(s:string)=>/^(reports|reviews|tracks)\//.test(s)&&uuid.test(s.split('/')[1])&&s.split('/').length===2
const conflict='云端已有更新，请重新同步。双方内容均已保留。'
async function directory(path:string,create=false){
  if(create)await mkdir(path,{recursive:true})
  if(!(await lstat(path)).isDirectory())throw Error('同步目录不可用或是链接')
  return path
}
async function file(path:string,max=limit){
  const st=await lstat(path)
  if(!st.isFile()||st.nlink!==1||st.size>max)throw Error('文件过大或不是普通文件')
  return readFile(path)
}
async function publish(path:string,data:Buffer){
  const tmp=path+'.'+randomUUID()+'.tmp'
  try{
    await writeFile(tmp,data,{flag:'wx',mode:0o600})
    await link(tmp,path)
  }finally{await rm(tmp,{force:true})}
}
async function atomic(path:string,data:Buffer,check?:()=>Promise<void>){
  const tmp=path+'.'+randomUUID()+'.tmp'
  try{
    await writeFile(tmp,data,{flag:'wx',mode:0o600})
    await check?.()
    await rename(tmp,path)
  }finally{await rm(tmp,{force:true})}
}
function indexOf(bytes:Buffer):Index{
  const idx=JSON.parse(bytes.toString())
  if(idx?.version!==1||!idx.objects||!idx.heads||Array.isArray(idx.objects)||Array.isArray(idx.heads))throw Error('无法识别云端项目库')
  for(const [k,v] of Object.entries(idx.objects)){
    if(!hash.test(k)||typeof v!=='number'||!Number.isSafeInteger(v)||v<0||v>limit)throw Error('云端文件大小异常')
  }
  for(const [k,v] of Object.entries(idx.heads)){
    if(!(projectKey(k)||archiveKey(k)||k==='preferences')||typeof v!=='string'||!hash.test(v)||!Object.hasOwn(idx.objects,v))throw Error('云端目录索引无效')
  }
  return idx
}
async function validateProject(bytes:Buffer,assets:string){
  const deck=JSON.parse(bytes.toString())
  const formats:Record<string,string>={gif:'image/gif',png:'image/png',jpg:'image/jpeg',svg:'image/svg+xml',mp3:'audio/mpeg',mp4:'video/mp4'}
  let total=bytes.length
  for(const pic of [...Object.values(deck.assets??{}),...deck.pages.map((p:{picture?:unknown})=>p.picture).filter(Boolean)] as {data:string}[]){
    const name=pic.data.slice(7)
    const data=await file(join(assets,name),40*1024*1024)
    total+=4*Math.ceil(data.length/3)
    if(total>40*1024*1024)throw Error('项目和素材总大小超过 40 MiB')
    pic.data='data:'+formats[name.split('.')[1]]+';base64,'+data.toString('base64')
  }
  parseBackup(JSON.stringify(deck))
}
function projectFiles(bytes:Buffer,id:string){
  const deck=JSON.parse(bytes.toString())
  if(deck.projectId!==id||!Array.isArray(deck.pages)||!deck.pages.length||deck.pages.length>100)throw Error('项目和目录不匹配')
  const names=new Set<string>()
  for(const item of [...Object.values(deck.assets??{}),...deck.pages.map((p:{picture?:unknown})=>p.picture).filter(Boolean)] as {data:string}[]){
    if(typeof item.data!=='string'||!/^assets\/[a-f0-9]{64}\.(png|gif|jpg|svg|mp3|mp4)$/.test(item.data))throw Error('请先在本机保存项目，确保素材按内容命名')
    names.add(item.data.slice(7))
  }
  return names
}
function attachment(key:string,bytes:Buffer){
  const data=JSON.parse(bytes.toString())
  if(data.version!==1||data.id!==key.split('/')[1])throw Error('试讲记录不匹配')
  if(key.startsWith('reviews/'))return
  const audio=key.startsWith('tracks/')
  const f=audio?data.file:data.files?.[0]
  if(!audio&&(!data.report?.portable||data.snapshot||data.files?.length!==1))throw Error('不能上传完整的本机试讲快照')
  if(f?.kind!==(audio?'audio':'deck')||typeof f.hash!=='string'||!hash.test(f.hash))throw Error('试讲附件信息无效')
  return {kind:audio?'audio':'objects',id:f.hash as string}
}
function syncRange(input:Pick<Input,'range'|'personal'>,previous?:Range):Range{
  if(input.range!==undefined){
    if(!['project','library','personal'].includes(input.range))throw Error('同步范围无效')
    return input.range
  }
  if(previous==='project'||(previous&&input.personal===undefined))return previous
  return input.personal===true?'personal':'library'
}
function projectState(current?:string,remote?:string,prior?:string){
  if(!current&&!remote)return 'missing'
  if(current===remote)return 'same'
  if(prior&&(!current||!remote))return 'conflict'
  if(!remote||remote===prior)return 'local'
  if(!current||current===prior)return 'remote'
  return 'conflict'
}
export async function cloudConfig(credentials:Credentials):Promise<Config|undefined>{
  const saved=(await credentials.resolve(ref))?.value
  if(!saved)return
  try{
    const config=JSON.parse(saved),range=syncRange(config)
    return {...config,range,personal:range==='personal'}
  }catch{throw Error('坚果云凭据无效，请重新连接')}
}
export function cloudSync(credentials:Credentials,location:()=>Promise<string>,scope:()=>Promise<{enabled:boolean;audio:boolean}>,
  home=process.env.DSH_HOME||join(homedir(),'.dsh'),request:typeof fetch=fetch){
  const storage=join(home,'talk-lab','cloud')
  let busy=false
  let progress:(()=>string)|undefined
  let retryAt=0
  const calls:number[]=[]
  async function run(input:Input,emit:Log,traceId:string){
    const started=Date.now()
    let stage='prepare',http:number|undefined,uploaded=0,downloaded=0,reused=0
    const log=(message:string,fields:Record<string,unknown>={})=>emit(message,{traceId,stage,...fields})
    const root=await location()
    const old=await cloudConfig(credentials)
    const check=input.action==='check'
    if(input.project!==undefined&&(typeof input.project!=='string'||!uuid.test(input.project)))throw Error('项目 ID 无效')
    if(check&&!input.project)throw Error('请指定要检查的项目')
    const focus=input.compare
    if([focus,input.pull].some(k=>k!==undefined&&(typeof k!=='string'||!projectKey(k)||input.action!=='sync')))throw Error('项目参数无效')
    if(input.accept!==undefined&&(!focus||typeof input.accept!=='string'))throw Error('请先对比项目')
    const target=focus??input.pull??(input.project&&'project/'+input.project)
    if(input.project&&target!=='project/'+input.project)throw Error('同步项目不匹配')
    if(input.action==='disconnect'){
      if(busy)throw Error('正在同步，请稍后断开')
      await credentials.unset(ref)
      return {connected:false}
    }
    if(input.compare!==undefined&&input.pull!==undefined)throw Error('请分别执行下载与冲突处理')
    const connecting=input.action==='connect'||input.action==='test'
    const range=connecting?syncRange(input):old?.range??'project'
    const config:Config=connecting
      ?{root,range,selective:input.selective===true,account:input.account?.trim()??'',password:input.password??'',folder:input.folder?.trim()??'',personal:range==='personal',auto:input.auto===true}
      :old??{root,range:'project',account:'',password:'',folder:'',auto:false,personal:false}
    const replacing=input.action==='replace-password'
    if(replacing){
      if(!old||old.account!==input.account||old.folder!==input.folder||typeof input.password!=='string')throw Error('坚果云连接已变化，请重新打开设置')
      config.password=input.password
    }
    const {account,password,folder}=config
    const path=join(storage,sha(JSON.stringify([root,account,folder]))+'.json')
    let state=empty()
    try{state=JSON.parse((await file(path,16*1024*1024)).toString())}catch(e){if(!missing(e))throw e}
    retryAt=Math.max(retryAt,state.failure?.retryAt??0,state.retryAt??0)
    const projectStats=(key:string)=>((state.projects??={})[key]??={upload:0,download:0,size:0})
    const stats=target?projectStats(target):state
    const checkpoint=async()=>atomic(path,Buffer.from(JSON.stringify(state)))
    const conflicts=()=>target?state.conflicts.filter(k=>k===target):state.conflicts
    const status=()=>({connected:!!old&&old.root===root,account,folder,auto:config.auto,range:config.range,personal:config.personal,
      available:input.project?[]:state.available??[],selective:!!config.selective,summary:stats.summary,failure:stats.failure,last:stats.last,upload:stats.upload,download:stats.download,size:stats.size,conflicts:conflicts(),retryAt})
    if(input.action==='status')return old&&old.root!==root?
      {connected:false,account:'',folder:'',auto:false,range:'project',personal:false,...empty(),busy}: {...status(),busy,stage:progress?.()}
    if(busy)throw Error('正在同步，请稍后再试')
    if(input.action==='options'&&old&&old.root===root&&input.root===root){
      const range=syncRange(input,old.range)
      const next={...old,range,selective:input.selective??old.selective,auto:input.auto===undefined?old.auto:input.auto===true,personal:range==='personal'}
      try{await credentials.set(ref,JSON.stringify(next))}catch{throw Error('无法保存同步设置')}
      return {...status(),range,selective:!!next.selective,auto:next.auto,personal:next.personal}
    }
    if(!['sync','check','test','connect','replace-password'].includes(input.action)||config.root!==root||input.root!==root)throw Error('本机目录已改变，请重新连接')
    if(input.action==='sync'&&!target&&config.range==='project')throw Error('请选择要同步的项目')
    if(input.automatic===true&&!config.auto)throw Error('自动同步已关闭')
    if(!/^[^\s:@]+@[^\s:@]+$/.test(account)||!password||password.length>512)throw Error('请填写坚果云邮箱和应用密码')
    if(!/^[\p{L}\p{N}_ -]{1,64}$/u.test(folder))throw Error('云端文件夹仅支持文字、数字、空格、短横线和下划线')
    busy=true
    progress=()=>stage
    const url=base+encodeURIComponent(folder)+'/'
    async function dav(method:string,endpoint:string,body?:Buffer,headers:Record<string,string>={}){
      const before=Date.now()
      stage=method==='PROPFIND'?(endpoint===base?'auth':'folder-check'):method==='MKCOL'?'folder-create':
        endpoint.endsWith('coach-v1.json')?(method==='GET'?'index-read':'index-write'):(method==='GET'?'file-read':'file-write')
      http=undefined
      if(Date.now()<retryAt)throw Error('坚果云请求过于频繁，请稍后重试')
      while(calls.length&&calls[0]<Date.now()-1800000)calls.shift()
      if(calls.length>=540){retryAt=calls[0]+1800000;throw Error('本轮请求已达上限，稍后继续')}
      calls.push(Date.now())
      let res:Response
      try{
        res=await request(endpoint,{method,redirect:'error',signal:AbortSignal.timeout(90000),
          headers:{Authorization:'Basic '+Buffer.from(account+':'+password).toString('base64'),...headers},
          body:body?new Uint8Array(body):undefined})
      }catch(e){
        const cause=(e as {cause?:{code?:string}})?.cause?.code
        const code=cause&&/^[A-Z_0-9]{2,40}$/.test(cause)?cause:'NETWORK'
        log('failed',{method,code,durationMs:Date.now()-before})
        throw Error('无法连接坚果云，请检查网络后重试')
      }
      http=res.status
      log('finished',{method,http,bytes:body?.length,durationMs:Date.now()-before})
      if(method==='GET'&&endpoint.endsWith('coach-v1.json')&&http===409){
        await res.body?.cancel()
        return res
      }
      if(body)stats.upload+=body.length
      if(!res.ok&&res.status!==404&&!(method==='MKCOL'&&res.status===405)){
        await res.body?.cancel()
        if(res.status===401||res.status===403)throw Error('请检查账号、应用密码和文件夹权限')
        if(res.status===409||res.status===412)throw Error(conflict)
        if(res.status===429||res.status===503){retryAt=Date.now()+Math.max(60,Number(res.headers.get('Retry-After'))||0)*1000;throw Error('坚果云暂时繁忙，请稍后再试')}
        if(res.status===507)throw Error('坚果云空间不足')
        throw Error('坚果云请求失败（'+res.status+'）')
      }
      if(method!=='GET'||!res.ok)await res.body?.cancel()
      return res
    }
    async function download(res:Response,max:number){
      if(!res.ok||!res.body)throw Error('云端文件尚未就绪')
      const reader=res.body.getReader(),parts:Buffer[]=[]
      let n=0
      while(true){
        const {done,value}=await reader.read()
        if(done)break
        stats.download+=value.length
        n+=value.length
        if(n>max){await reader.cancel();throw Error('云端文件超过大小限制')}
        parts.push(Buffer.from(value))
      }
      return Buffer.concat(parts)
    }
    try{
      stage=input.action==='sync'||check?'sync':'auth'
      log('started',{operation:input.action})
      if(connecting||replacing){
        const result=await dav('PROPFIND',base,undefined,{Depth:'0'})
        if(result.status!==207)throw Error('坚果云未返回有效的 WebDAV 响应')
        if(input.action==='test'){log('completed',{success:true});return {tested:true}}
        try{await credentials.set(ref,JSON.stringify(config))}catch{throw Error('无法保存坚果云凭据，请检查 DSH 凭据服务')}
        log('completed',{success:true})
        return {...status(),connected:true}
      }
      if(!check)await directory(storage,true)
      await directory(root,!check)
      const indexURL=url+'coach-v1.json'
      const head=await dav('GET',indexURL)
      const etag=head.headers.get('etag')
      let first=head.status===404
      if(head.status===409){
        // Nutstore returns 409 for a missing parent, not just for concurrent writes.
        const folderStatus=await dav('PROPFIND',url,undefined,{Depth:'0'})
        if(folderStatus.status!==404){stage='index-read';http=409;throw Error(conflict)}
        first=true
      }
      if(!check&&first&&Object.keys(state.heads).length)throw Error('找不到原来的云端索引，已暂停同步')
      if(!first&&(!etag||etag.startsWith('W/')))throw Error('云端缺少版本标记，已暂停同步')
      const idx:Index=first?{version:1,heads:{},objects:{}}:indexOf(await download(head,16*1024*1024))
      stage='scan';http=undefined
      const opts=target?{enabled:false,audio:false}:await scope()
      if(await location()!==root)throw Error('本机目录已改变，请重新连接')
      const local=new Map<string,{path:string;bytes:Buffer}>()
      const dirs=new Map<string,string>()
      if(focus&&!state.conflicts.includes(focus))throw Error('请重新检查冲突')
      async function scan(dir:string){
        await directory(dir)
        const path=join(dir,'slides.studio.json'),bytes=await file(path,40*1024*1024)
        const id=JSON.parse(bytes.toString()).projectId
        if(target&&id!==target.slice(8))throw Error('项目和目录不匹配')
        if(typeof id!=='string'||!uuid.test(id))return
        if(dirs.has(id))throw Error('本机存在同一项目的多个副本')
        if((await readdir(dir)).some(n=>/slides.*(?:conflict|冲突).*json$/i.test(n)))throw Error('请先处理本机冲突副本')
        dirs.set(id,dir)
        local.set('project/'+id,{path,bytes})
      }
      if(target){
        const id=target.slice(8)
        let dir=join(root,projectStats(target).dir??'PPT-'+id)
        try{dir=(await file(join(home,'talk-lab','project-links',id+'.txt'),16384)).toString()}catch(e){if(!missing(e))throw e}
        if(dirname(dir)!==root||resolve(dir)!==dir||basename(dir)==='rehearsals')throw Error('项目不在当前同步目录')
        try{await scan(dir)}catch(e){if(!missing(e))throw e}
        if(check){
          const here=local.get(target)
          const result=projectState(here&&sha(here.bytes),idx.heads[target],state.heads[target])
          log('completed',{success:true,state:result})
          return {state:result}
        }
        if(!local.has(target)&&!input.pull)throw Error('本机原稿缺失，请先恢复文件')
      }else for(const entry of await readdir(root,{withFileTypes:true})){
        if(!entry.isDirectory()||entry.name==='rehearsals')continue
        try{await scan(join(root,entry.name))}catch(e){if(!missing(e))throw e}
      }
      if(focus&&(!local.has(focus)||!idx.heads[focus]))throw Error('本机或云端原稿缺失，请先恢复文件')
      const archive=opts.enabled?await directory(join(root,'rehearsals'),true):''
      const kinds=opts.enabled?['reports','reviews',...(opts.audio?['tracks']:[])]:[]
      for(const kind of kinds){
        const dir=await directory(join(archive,kind),true)
        for(const name of await readdir(dir)){
          if(!name.endsWith('.json')||!uuid.test(name.slice(0,-5)))continue
          const path=join(dir,name)
          local.set(kind+'/'+name.slice(0,-5),{path,bytes:await file(path,16*1024*1024)})
        }
      }
      if(!target&&config.personal&&input.preferences&&(input.preferences!=='{}'||state.heads.preferences))local.set('preferences',{path:'',bytes:Buffer.from(input.preferences)})
      if(input.pull!==undefined&&(!config.selective||typeof input.pull!=='string'||!projectKey(input.pull)||!idx.heads[input.pull]||local.has(input.pull)))throw Error('项目状态已变化，请刷新')
      if(first){
        for(const endpoint of [url,url+'objects/']){
          const res=await dav('MKCOL',endpoint)
          if(res.status===404)throw Error('无法创建云端目录')
        }
      }
      const available=target?(state.available??[]).filter(k=>k!==target):[]
      const unresolved=target?state.conflicts.filter(k=>k!==target):[]
      const synced=new Map<string,Stats['summary']>()
      const staged=new Set<string>()
      const next={...state.heads}
      let changed=false,preferences:string|undefined
      async function upload(bytes:Buffer){
        const key=sha(bytes)
        staged.add(key)
        if(!Object.hasOwn(idx.objects,key)&&state.staged?.[key]===bytes.length)idx.objects[key]=bytes.length
        if(!Object.hasOwn(idx.objects,key)){
          const res=await dav('PUT',url+'objects/'+key,bytes)
          if(!res.ok)throw Error('云端素材目录不存在')
          uploaded++
          idx.objects[key]=bytes.length
          ;(state.staged??={})[key]=bytes.length
        }else reused++
        return key
      }
      async function fetchObject(key:string,max=limit){
        if(!hash.test(key)||!Object.hasOwn(idx.objects,key)||idx.objects[key]>max)throw Error('云端对象信息无效')
        const data=await download(await dav('GET',url+'objects/'+key),idx.objects[key])
        downloaded++
        if(sha(data)!==key)throw Error('下载校验失败，未替换本机文件')
        return data
      }
      for(const key of target?[target]:new Set([...Object.keys(idx.heads),...local.keys()])){
        const project=projectKey(key),personal=key==='preferences'
        const [kind,id]=key.split('/')
        if(personal?!config.personal||input.preferences===undefined:!project&&!kinds.includes(kind))continue
        const here=local.get(key),remote=idx.heads[key],prior=state.heads[key]
        const current=here&&sha(here.bytes)
        if(project&&!here&&!prior&&config.selective&&key!==input.pull){
          available.push(key)
          continue
        }
        const before={uploaded,downloaded,reused,at:Date.now()}
        const record=()=>{
          if(project)synced.set(key,{traceId,uploaded:uploaded-before.uploaded,downloaded:downloaded-before.downloaded,reused:reused-before.reused,durationMs:Date.now()-before.at})
        }
        if(current===remote){
          if(focus)throw Error('两端已一致，请重新同步')
          if(current&&here){
            next[key]=current
            // A synced manifest can outlive an attachment after an interrupted
            // filesystem sync. Repair missing blobs without replacing edits.
            const ensure=async(dir:string,name:string,digest:string)=>{
              try{
                const stat=await lstat(join(dir,name))
                if(!stat.isFile()||stat.nlink!==1||stat.size!==idx.objects[digest])throw Error('本机素材不完整，请保留副本后检查')
              }catch(e){
                if(!missing(e))throw e
                await publish(join(dir,name),await fetchObject(digest))
              }
            }
            if(project){
              const names=projectFiles(here.bytes,id)
              if(names.size){
                const assets=await directory(join(dirs.get(id)!,'assets'),true)
                for(const name of names)await ensure(assets,name,name.slice(0,64))
              }
            }else if(!personal){
              const blob=attachment(key,here.bytes)
              if(blob)await ensure(await directory(join(archive,blob.kind),true),blob.id+'.bin',blob.id)
            }
          }
          record();continue
        }
        if(personal&&current&&!remote&&input.preferences==='{}')continue
        if(!focus&&(project?projectState(current,remote,prior)==='conflict':
            (current&&remote&&(!personal||current!==prior&&remote!==prior))||(!remote&&prior))){
          unresolved.push(key);record();continue
        }
        const push=!focus&&!!here&&(!remote||remote===prior)
        const data=push?here!.bytes:await fetchObject(remote,project?40*1024*1024:16*1024*1024)
        async function transfer(dir:string,name:string,digest:string){
          const path=join(dir,name)
          try{
            const content=await file(path)
            if(sha(content)!==digest)throw Error('本机素材与记录不一致，请检查文件')
            if(push)await upload(content)
          }catch(e){
            if(!missing(e)||push)throw e
            await publish(path,await fetchObject(digest))
          }
        }
        if(project){
          const dir=dirs.get(id)??await directory(join(root,'PPT-'+id),true)
          dirs.set(id,dir)
          if(!push){
            const deck=JSON.parse(data.toString())
            if(typeof deck.name!=='string'||!Array.isArray(deck.pages)||deck.pages.some((page:unknown)=>!page||typeof page!=='object'))throw Error('云端课件格式错误')
          }
          if(focus&&here&&current){
            const mine=JSON.parse(here.bytes.toString()),theirs=JSON.parse(data.toString())
            projectFiles(data,id)
            const token=sha(JSON.stringify([key,current,remote,etag]))
            projectFiles(here.bytes,id)
            const view=(d:typeof mine)=>({name:String(d.name).slice(0,160),pages:d.pages.map((p:{id:string;title:string},i:number)=>({
              id:String(p.id).slice(0,80),title:String(p.title).slice(0,160),number:i+1,digest:sha(JSON.stringify(p))
            }))})
            const settings=(d:typeof mine)=>{const {pages,assets,...rest}=d;return sha(JSON.stringify(rest))}
            if(!input.accept)return {comparison:{token,local:view(mine),remote:view(theirs),settings:settings(mine)!==settings(theirs),assets:JSON.stringify(mine.assets)!==JSON.stringify(theirs.assets)}}
            if(input.accept!==token)throw Error('对比后原稿已变化，请重新对比')
          }
          const assets=await directory(join(dir,'assets'),true)
          for(const name of projectFiles(data,id))await transfer(assets,name,name.slice(0,64))
          await validateProject(data,assets)
          if(!push){
            const path=join(dir,'slides.studio.json')
            if(here){
              if(focus){
                const latest=await dav('GET',indexURL)
                await latest.body?.cancel()
                if(latest.status!==200||latest.headers.get('etag')!==etag)throw Error(conflict)
                // Publish an independent editable copy before touching the linked draft.
                const copyId=randomUUID(),copy=await directory(join(root,'PPT-'+copyId),true)
                const dest=await directory(join(copy,'assets'),true)
                for(const name of projectFiles(here.bytes,id)){
                  const bytes=await file(join(assets,name))
                  if(sha(bytes)!==name.slice(0,64))throw Error('本机素材不完整，已保留原稿')
                  await writeFile(join(dest,name),bytes,{flag:'wx'})
                }
                const localDeck=JSON.parse(here.bytes.toString())
                localDeck.projectId=copyId
                localDeck.name=String(localDeck.name).slice(0,60)+'（本机副本）'
                const bytes=Buffer.from(JSON.stringify(localDeck))
                await validateProject(bytes,dest)
                if(sha(await file(path))!==current)throw Error(conflict)
                await atomic(join(copy,'slides.studio.json'),bytes)
              }
              const history=await directory(join(await artifactRoot(home,dir,id),'.history'),true)
              await writeFile(join(history,Date.now()+'-'+randomUUID()+'.json'),here.bytes,{flag:'wx'})
              await atomic(path,data,async()=>{if(sha(await file(path))!==current)throw Error(conflict)})
            }else await publish(path,data)
          }
        }else if(personal){
          if(!push){
            preferences=data.toString()
            continue
          }
        }else{
          const object=attachment(key,data)
          if(object)await transfer(await directory(join(archive,object.kind),true),object.id+'.bin',object.id)
          if(!push)await publish(join(archive,kind,id+'.json'),data)
        }
        if(push){
          idx.heads[key]=await upload(data)
          changed=true
        }
        next[key]=idx.heads[key]
        if(!push)state.heads[key]=next[key]
        record()
      }
      if(changed){
        const payload=Buffer.from(JSON.stringify(idx))
        if(payload.length>16*1024*1024)throw Error('云端索引过大')
        const result=await dav('PUT',indexURL,payload,first?{'If-None-Match':'*'}:{'If-Match':etag!})
        if(!result.ok)throw Error(conflict)
      }
      state.conflicts=unresolved
      state.available=available
      if(!target)delete state.staged
      else if(state.staged)for(const key of staged)delete state.staged[key]
      state.heads=next
      if(!target)state.size=Object.values(idx.objects).reduce((n,size)=>n+size,0)
      const now=Date.now()
      for(const [key,summary] of synced){
        const item=projectStats(key),dir=dirs.get(key.slice(8))
        if(dir)item.dir=basename(dir)
        delete item.failure
        if(!unresolved.includes(key))item.last=now
        item.summary=summary
      }
      if(!target)state.last=now
      stats.summary={traceId,uploaded,downloaded,reused,durationMs:now-started}
      delete stats.failure
      stage='sync'
      log('completed',{uploaded,downloaded,reused,conflicts:conflicts().length,durationMs:now-started,success:!conflicts().length})
      return {...status(),preferences}
    }catch(e){
      if(http&&http<400)http=undefined
      const code=retryAt>Date.now()?'RATE_LIMIT':http&&http>=400?'HTTP_'+http:stage==='scan'?'LOCAL_FILES':e instanceof SyntaxError?'INVALID_JSON':'SYNC_FAILED'
      const failure={at:Date.now(),traceId,stage,code,http,retryAt:retryAt>Date.now()?retryAt:undefined}
      if(input.action==='sync'){stats.failure=failure;state.retryAt=failure.retryAt}
      log('failed',{...failure,success:false,uploaded,downloaded,reused,durationMs:Date.now()-started})
      if(e instanceof SyntaxError)throw Error('源稿或云端索引格式不正确，已暂停同步')
      throw e
    }finally{
      try{if(input.action==='sync')await checkpoint()}finally{busy=false;progress=undefined}
    }
  }
  let pending=false
  return async(input:Input,emit:Log=()=>{},traceId:string=randomUUID())=>{
    if(input.action==='status')return run(input,emit,traceId)
    if(pending)throw Error('正在同步，请稍后再试')
    pending=true
    try{return await run(input,emit,traceId)}finally{pending=false}
  }
}
