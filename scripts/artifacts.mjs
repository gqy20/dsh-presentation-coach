import {readdir,readFile,writeFile,lstat,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const groups=['desktop','layout','libreoffice','wps']
export async function artifacts(base,group,age,automatic=false){
  const packs=group==='pack'
  if(!packs&&!groups.includes(group))throw Error('未知测试目录')
  const folder=join(base,packs?'.pack':'.build-tmp')
  const stat=await lstat(folder).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!stat)return []
  if(!stat.isDirectory())throw Error('拒绝清理链接目录 '+folder)
  const pattern=packs?/^(?:gqy20-)?dsh-presentation-coach-\d+\.\d+\.\d+(?:-preview\.\d+)?\.tgz$/:new RegExp('^'+group+'-[a-zA-Z0-9]{6}$')
  const rows=[]
  for(const name of await readdir(folder)){
    if(!pattern.test(name))continue
    const path=join(folder,name)
    const info=await lstat(path)
    if(packs?!info.isFile():!info.isDirectory())continue
    if(!packs){
      const files=await readdir(path)
      if(files.includes('.keep')||automatic&&!files.includes('.passed'))continue
    }
    rows.push({name,path,time:info.mtimeMs})
  }
  return rows.sort((a,b)=>b.time-a.time).slice(2).filter(r=>r.time<Date.now()-age)
}

// Only generated run directories expire automatically. Never prune user archives or installed packages.
export async function expire(group,output){
  await writeFile(join(output,'.passed'),'',{flag:'wx'})
  for(const {path} of await artifacts(root,group,7*86400000,true))
    await rm(path,{recursive:true,force:true})
}

if(import.meta.main){
  const apply=process.argv.includes('--apply')
  const version=JSON.parse(await readFile(join(root,'package.json'),'utf8')).version
  for(const group of [...groups,'pack']){
    const rows=await artifacts(root,group,3600000)
    for(const {name,path} of rows){
      if(name.endsWith('-'+version+'.tgz'))continue
      console.log(apply?'清理':'候选',path)
      if(apply)await rm(path,{recursive:true,force:true})
    }
  }
}
