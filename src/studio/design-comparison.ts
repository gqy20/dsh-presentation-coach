import type {Batch} from './batch'

export type DesignChoice={label:string;batch:Batch}

// A single thumbnail cannot represent global changes, hidden metadata or other pages.
export function choicePage(batch:Batch){
  if(Object.keys(batch).length!==1)return
  const change=batch.restyle??batch.transform??batch.standardize
  if(change)return Array.isArray(change.pages)&&change.pages.length===1?change.pages[0]:undefined
  if(batch.updates?.length!==1)return
  const row=batch.updates[0]
  if(Object.keys(row).some(key=>!['number','elements','canvas','layout','title','body','font','textSize','textColor','paragraphGap','headerTracking','headerMode','latinFont','latinScale','codeFont','bulletShape','bulletSize','bulletGap','table','chart'].includes(key)))return
  return row.number
}
