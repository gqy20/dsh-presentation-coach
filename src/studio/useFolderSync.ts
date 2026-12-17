import {read,remove} from '../workspace/storage'
import {bindingKey,rememberSource,syncReason,type SavedSource} from './source-binding'
import {startMetric} from './performance'
import {useState,useEffect,useRef} from 'react'
import {authorize,pickJson,openDirectory,pickRoot,saveDirectory,type Directory} from './directory'
import {checkpoint,parseMarkdown,sameAssets,type Deck} from './model'
import {sameDeck} from '../workspace/formats'
import {lastSourceEdit} from './source'
import {message,type DraftState} from './useProjectDraft'

export function useFolderSync(state:DraftState,paused:boolean,followEdit:(next:Deck,id?:string)=>void){
  const {p,live,current,directory,folderName,showFolder,showBranch,syncFail,incoming,reviewDirectory,change,pendingSave,conflict}=state
  const draft=p.draft
  const [waiting,wait]=useState<SavedSource>()
  const generation=useRef(0)
  const initial=useRef(p)
  async function connect(saved:SavedSource,interactive:boolean){
    const token=++generation.current
    const valid=()=>live.current&&generation.current===token
    const {root,revision}=saved
    try{
      const allowed=await authorize(root,interactive)
      if(!valid())return
      if(!allowed)throw Error('请重新授权源稿')
      const next=await openDirectory(root)
      if(!valid())return
      showFolder(root.name);wait(undefined);syncFail('')
      const local=current.current.draft
      if(sameDeck(local,next.deck)){
        directory.current={...next,deck:local}
        await rememberSource(p.id,root,state.queue.base).catch(()=>syncFail('无法记住关联'))
      }else if(revision===initial.current.revision&&current.current===initial.current&&
        local.pages.every(old=>next.deck.pages.some(page=>page.id===old.id))){
        // Let the idle reader verify the disk again before accepting an offline edit.
        directory.current={...next,deck:local,refresh:true}
      }else{
        directory.current=undefined
        reviewDirectory(next)
      }
    }catch(error){
      if(!valid())return
      if(revision<0)throw error
      wait(saved);showFolder(root.name);syncFail(message(error))
    }
  }
  useEffect(()=>{
    const token=generation.current
    const base=directory.current
    if(base)void rememberSource(p.id,base.root,p.revision).catch(()=>syncFail('无法记住关联'))
    else void read<SavedSource>(bindingKey(p.id)).then(saved=>{
      if(saved&&token===generation.current&&live.current)return connect(saved,false)
    }).catch(error=>syncFail(message(error)))
    return ()=>{generation.current++}
  },[])
  useEffect(()=>{
    const migrated=(event:Event)=>{
      if((event as CustomEvent).detail!==p.id||directory.current||incoming||waiting)return
      void read<SavedSource>(bindingKey(p.id)).then(saved=>{
        if(saved&&live.current&&!directory.current)return connect(saved,false)
      }).catch(error=>syncFail(message(error)))
    }
    window.addEventListener('coach-source-linked',migrated)
    return ()=>window.removeEventListener('coach-source-linked',migrated)
  },[incoming,waiting])
  async function bindSource(json:boolean){
    try{await connect({root:json?await pickJson():await pickRoot(),revision:-1},true)}
    catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))throw error}
  }
  async function retry(){
    if(waiting)return connect(waiting,true)
    if(directory.current&&await authorize(directory.current.root,true))await state.syncDraft(draft)
  }
  function adopt(next:Directory){
    const before=checkpoint(current.current,'同步前')
    const previous=current.current.draft
    const prior=new Map(previous.pages.map(page=>[page.id,page]))
    const assets=sameAssets(previous,next.deck)?previous.assets:next.deck.assets
    const pages=next.deck.pages.map(page=>{
      const old=prior.get(page.id)
      return old&&JSON.stringify(old)===JSON.stringify(page)?old:page
    })
    next={...next,deck:{...next.deck,pages,assets}}
    const base=directory.current
    // Compare two serialized Markdown revisions first. Export rewrites image
    // references and may reorder fields without a user edit on those pages.
    const sourcePage=base?.root===next.root&&base.root.kind==='directory'&&base.text!==next.text
      ?lastSourceEdit(parseMarkdown(base.text),parseMarkdown(next.text)):undefined
    directory.current=next
    syncFail('');reviewDirectory(undefined)
    change(checkpoint({...before,draft:next.deck},'同步源稿'))
    followEdit(next.deck,sourcePage??lastSourceEdit(previous,next.deck))
  }
  useEffect(()=>{
    if(!folderName||paused||pendingSave||conflict||incoming)return
    let closed=false,checking=false
    let lastFailure='',lastCheck=Date.now()
    const poll=async()=>{
      const base=directory.current
      if(!base||checking||document.hidden)return
      checking=true
      const finish=startMetric('sync.read',p.id,draft)
      try{
        const verify=Date.now()-lastCheck>30000
        const next=await openDirectory(base.root,base,verify)
        if(verify)lastCheck=Date.now()
        if(closed||directory.current!==base||current.current!==p)return
        lastFailure=''
        if(next===base){if(base.deck===draft)syncFail('');return}
        await new Promise(resolve=>setTimeout(resolve,500))
        if(await openDirectory(base.root,next,true)!==next||closed||directory.current!==base||current.current!==p)return
        if(sameDeck(next.deck,draft)){
          directory.current={...next,deck:draft};syncFail('')
        }else if(base.deck!==draft&&!sameDeck(base.deck,draft)||base.deck.pages.some(old=>!next.deck.pages.some(item=>item.id===old.id)))reviewDirectory(next)
        else adopt(next)
        finish(true)
      }catch(error){
        if(!closed){
          const reason=syncReason(error)
          if(lastFailure!==reason)finish(false,{reason})
          lastFailure=reason;syncFail(message(error))
        }
      }
      finally{checking=false}
    }
    if(directory.current?.refresh)void poll()
    const timer=setInterval(poll,1100)
    document.addEventListener('visibilitychange',poll)
    return ()=>{closed=true;clearInterval(timer);document.removeEventListener('visibilitychange',poll)}
  },[folderName,p,paused,pendingSave,conflict,incoming])
  function disconnect(){
    generation.current++;wait(undefined)
    void remove(bindingKey(p.id)).catch(()=>syncFail('清除关联失败'))
    directory.current=undefined;showFolder(undefined);syncFail('');reviewDirectory(undefined);showBranch('')}
  async function saveAsFolder(){
    try{
      generation.current++
      const root=await pickRoot()
      const next=await saveDirectory(root,draft,undefined,()=>current.current===p&&live.current)
      directory.current=next;showFolder(root.name);showBranch('');syncFail('');reviewDirectory(undefined)
      change(checkpoint(p,'另存源稿目录'),false)
    }catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))throw error}
  }
  return {adopt,disconnect,saveAsFolder,bindSource,retry}
}
