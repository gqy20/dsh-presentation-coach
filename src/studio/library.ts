import {prune} from './project-files'
import {hydrate,separate} from './assets'
import { read, update } from '../workspace/storage'
import { packProject, unpackProject } from '../workspace/formats'
import { checkpoint, project, type Project, type Deck } from './model'

type Entry={id:string;name:string;date:number}
const listKey='studio:index'
const key=(id:string)=>'studio:project:'+id
export async function projects(){
  return (await read<Entry[]>(listKey))??[]
}
export async function getProject(id:string) {
  return hydrate(unpackProject(await read<unknown>(key(id))),read<string>)
}
// The recent-project card needs the original page count and headings, but only cover media.
export async function getCover(id:string){
  const saved=unpackProject(await read<unknown>(key(id)))
  const draft=saved.draft
  const cover=prune({...draft,pages:draft.pages.slice(0,1)})
  const loaded=await hydrate({...saved,versions:[],draft:cover},read<string>)
  return {...loaded.draft,pages:[loaded.draft.pages[0],...draft.pages.slice(1).map(p=>({...p,picture:undefined}))]}
}
export class Conflict extends Error {
  constructor(public saved:Project){
    super('另一窗口更新了此项目。可选择合并、另存副本或采用已保存稿。')
  }
}
// Keep the index and project in one transaction. Two open windows may not overwrite each other.
export async function storeProject(p:Project,guard?:()=>void){
  const next={...p,revision:p.revision+1}
  const packed=await separate(next)
  try{
    await update<unknown,Entry[]>(key(p.id),listKey,(prev,list=[])=>{
      // Permission and active project may change during asset encoding or queueing.
      guard?.()
      const saved=prev===undefined?undefined:unpackProject(prev)
      if((saved?.revision??0)!==p.revision)throw new Conflict(saved??next)
      return [packProject(packed.project),[{id:p.id,name:p.draft.name,date:Date.now()},...list.filter(x=>x.id!==p.id)]]
    },packed.records)
  }catch(error){
    if(error instanceof Conflict)throw new Conflict(await hydrate(error.saved,read<string>))
    throw error
  }
  return next
}
export async function createProject(deck:Deck,reason?:string){
  const initial=project(deck)
  return storeProject(reason?checkpoint(initial,reason):initial)
}
