import {useEffect} from 'react'
import {openDirectory,pickRoot,saveDirectory,type Directory} from './directory'
import {checkpoint,parseMarkdown,type Deck} from './model'
import {sameDeck} from '../workspace/formats'
import {lastSourceEdit} from './source'
import {message,type DraftState} from './useProjectDraft'

export function useFolderSync(state:DraftState,paused:boolean,followEdit:(next:Deck,id?:string)=>void){
  const {p,live,current,directory,folderName,showFolder,showBranch,syncFail,incoming,reviewDirectory,change,pendingSave,conflict}=state
  const draft=p.draft
  function adopt(next:Directory){
    const before=checkpoint(current.current,'目录更新前')
    const previous=parseMarkdown(directory.current!.text)
    directory.current=next
    syncFail('');reviewDirectory(undefined)
    change(checkpoint({...before,draft:next.deck},'同步源稿'))
    followEdit(next.deck,lastSourceEdit(previous,parseMarkdown(next.text)))
  }
  useEffect(()=>{
    if(!folderName||paused||pendingSave||conflict||incoming)return
    let closed=false,checking=false
    const timer=setInterval(async()=>{
      const base=directory.current
      if(!base||checking||document.hidden)return
      checking=true
      try{
        const next=await openDirectory(base.root,base)
        if(closed||directory.current!==base||current.current!==p)return
        if(next===base){if(base.deck===draft)syncFail('');return}
        await new Promise(resolve=>setTimeout(resolve,300))
        if(await openDirectory(base.root,next)!==next||closed||directory.current!==base||current.current!==p)return
        if(base.deck!==draft&&!sameDeck(base.deck,draft)||base.deck.pages.some(old=>!next.deck.pages.some(item=>item.id===old.id)))reviewDirectory(next)
        else adopt(next)
      }catch(error){if(!closed)syncFail(message(error))}
      finally{checking=false}
    },1100)
    return ()=>{closed=true;clearInterval(timer)}
  },[folderName,p,paused,pendingSave,conflict,incoming])
  function disconnect(){directory.current=undefined;showFolder(undefined);syncFail('');reviewDirectory(undefined);showBranch('')}
  async function saveAsFolder(){
    try{
      const root=await pickRoot()
      const next=await saveDirectory(root,draft,undefined,()=>current.current===p&&live.current)
      directory.current=next;showFolder(root.name);showBranch('');syncFail('');reviewDirectory(undefined)
      change(checkpoint(p,'另存源稿目录'),false)
    }catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))throw error}
  }
  return {adopt,disconnect,saveAsFolder}
}
