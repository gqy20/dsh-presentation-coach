import { read, update } from '../workspace/storage'
import { normalizePage, project, type Project, type Deck } from './model'

type Entry={id:string;name:string;date:number}
const listKey='studio:index'
const key=(id:string)=>'studio:project:'+id
export async function projects(){
  return (await read<Entry[]>(listKey))??[]
}
export async function getProject(id:string) {
  const p=await read<Project>(key(id))
  if(!p)throw Error('找不到项目，请重新打开制作面板')
  const upgrade=(d:Deck)=>({...d,pages:d.pages.map(normalizePage)})
  return {...p,draft:upgrade(p.draft),versions:p.versions.map(v=>({...v,deck:upgrade(v.deck)}))}
}
// Keep the index and project in one transaction. Two open windows may not overwrite each other.
export async function storeProject(p:Project){
  const next={...p,revision:p.revision+1}
  await update<Project,Entry[]>(key(p.id),listKey,(prev,list=[])=>{
    if((prev?.revision??0)!==p.revision)throw Error('另一窗口更新了此项目。请导出项目文件备份后重新打开。')
    return [next,[{id:p.id,name:p.draft.name,date:Date.now()},...list.filter(x=>x.id!==p.id)]]
  })
  return next
}
export async function createProject(deck:Deck){
  return storeProject(project(deck))
}
