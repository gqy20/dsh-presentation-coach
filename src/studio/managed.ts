import {api} from '../workspace/transport'
import {read} from '../workspace/storage'
import {bindingKey,rememberSource,type SavedSource} from './source-binding'
import {createManaged,type ManagedRoot} from './directory'
import {getProject,projects} from './library'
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
    throw Error('这是托管源稿，请在存储管理中恢复关联，或从项目目录打开')
  }
  for(const {id} of await projects()){
    const saved=await read<SavedSource>(bindingKey(id))
    if(saved?.root.kind==='file'&&await file.isSameEntry(saved.root))return id
  }
}

export async function migrateProjects(){
  let migrated=0,skipped=0
  const failed:string[]=[]
  for(const {id,name} of await projects()){
    try{
      if(await read(bindingKey(id))||await read(markdownKey(id))){skipped++;continue}
      const project=await getProject(id)
      await manageProject(project)
      window.dispatchEvent(new CustomEvent('coach-source-linked',{detail:id}))
      migrated++
    }catch{failed.push(name)}
  }
  return '已迁移 '+migrated+' 个，跳过 '+skipped+' 个'+(failed.length?'，未迁移：'+failed.join('、'):'')
}

export const markdownKey=(id:string)=>'studio:markdown:'+id
