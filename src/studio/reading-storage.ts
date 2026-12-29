import {database,read} from '../workspace/storage'
import type {Edits} from './reading-edition'

export type ReadingRecord={version:string;edits:Edits;visible?:string[]}
const key=(project:string)=>'reading:v1:'+project
export async function loadReading(project:string):Promise<ReadingRecord>{
  const result=await read<ReadingRecord>(key(project))
  if(result===undefined)return {version:'',edits:new Map()}
  if(!(result?.edits instanceof Map)||!result.version)throw Error('本机阅读版记录格式异常')
  return result
}

// The same compare-and-set applies to clearing. A stale tab must never resurrect
// an edition that was deleted or overwrite newly edited material.
export async function saveReading(project:string,version:string,edits?:Edits,visible?:string[]){
  const db=await database,id=key(project),next=edits?crypto.randomUUID():''
  return new Promise<string>((resolve,reject)=>{
    const tx=db.transaction('local','readwrite'),store=tx.objectStore('local')
    const current=store.get(id)
    current.onsuccess=()=>{
      if((current.result?.version??'')!==version){
        reject(Error('另一窗口已修改阅读版。请复制要保留的说明，再关闭并重新打开。'))
        tx.abort();return
      }
      if(edits)store.put({version:next,edits,visible},id)
      else store.delete(id)
    }
    tx.oncomplete=()=>resolve(next)
    tx.onabort=()=>reject(Error('无法保存阅读版，请检查本机存储空间'))
  })
}
