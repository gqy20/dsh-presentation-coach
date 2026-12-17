import {api} from '../workspace/transport'
import {read} from '../workspace/storage'
import {bindingKey,rememberSource,type SavedSource} from './source-binding'
import {createManaged,type ManagedRoot} from './directory'
import {project as create,parseBackup} from './model'
import {getProject,projects,storeProject} from './library'
import type {Project} from './model'

export async function manageProject(project:Project){
  const existing=await api('project-disk',{action:'locate',id:project.id})
  if(existing.path){
    const root:ManagedRoot={kind:'managed',name:existing.path,id:project.id}
    await rememberSource(project.id,root,-1)
    return
  }
  const directory=await createManaged(project.id,project.draft)
  await rememberSource(project.id,directory.root,project.revision)
  return directory
}

export async function findBinding(file:FileSystemFileHandle){
  const input=await file.getFile()
  if(input.size>40*1024*1024)throw Error('项目超过 40 MiB')
  const {projectId}=JSON.parse(await input.text())
  if(projectId){
    if(typeof projectId!=='string')throw Error('项目 ID 无效')
    const saved=await read<SavedSource>(bindingKey(projectId))
    if(saved?.root.kind==='managed'&&saved.root.id===projectId)return projectId
    throw Error('请在「存储与同步」里扫描项目目录，或直接打开源稿目录')
  }
  for(const {id} of await projects()){
    const saved=await read<SavedSource>(bindingKey(id))
    if(saved?.root.kind==='file'&&await file.isSameEntry(saved.root))return id
  }
}

async function linked(id:string){
  return !!(await read(bindingKey(id))||await read(markdownKey(id)))
}
export async function unlinkedCount(){
  const items=await projects()
  return (await Promise.all(items.map(p=>linked(p.id)))).filter(value=>!value).length
}

export async function migrateProjects(){
  let migrated=0,skipped=0
  const failed:string[]=[]
  for(const {id,name} of await projects()){
    try{
      if(await linked(id)){skipped++;continue}
      const project=await getProject(id)
      await manageProject(project)
      window.dispatchEvent(new CustomEvent('coach-source-linked',{detail:id}))
      migrated++
    }catch{failed.push(name)}
  }
  return '已迁移 '+migrated+' 个，跳过 '+skipped+' 个'+(failed.length?'，未迁移：'+failed.join('、'):'')
}

export async function discoverProjects(){
  const {projects:found}=await api('project-disk',{action:'discover'}) as {projects:{id:string;path:string}[]}
  const known=new Set((await projects()).map(p=>p.id))
  let added=0,blocked=0
  for(const {id} of found){
    if(found.filter(p=>p.id===id).length!==1){blocked++;continue}
    if(known.has(id)){
      const binding=await read<SavedSource>(bindingKey(id))
      if(binding?.root.kind!=='managed'||binding.root.name!==found.find(p=>p.id===id)?.path)blocked++
      continue
    }
    try{
      const {path,text}=await api('project-disk',{action:'adopt',id})
      const draft=parseBackup(text)
      const saved=await storeProject({...create(draft),id})
      await rememberSource(id,{kind:'managed',name:path,id},saved.revision)
      added++
    }catch{blocked++}
  }
  if(added)window.dispatchEvent(new Event('coach-projects-discovered'))
  return {added,blocked}
}

export const markdownKey=(id:string)=>'studio:markdown:'+id
