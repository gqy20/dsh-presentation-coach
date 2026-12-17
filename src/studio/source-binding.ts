import {save} from '../workspace/storage'
import type {SourceRoot} from './directory'

export const bindingKey=(id:string)=>'studio:source:'+id
export type SavedSource={root:SourceRoot;revision:number}
export function rememberSource(id:string,root:SourceRoot,revision:number){
  return save(bindingKey(id),{root,revision})
}
export function syncReason(error:unknown){
  if(error instanceof DOMException&&error.name==='NotAllowedError')return 'permission'
  if(error instanceof Error&&error.message.includes('冲突'))return 'conflict'
  return error instanceof DOMException?'io':'invalid'
}
