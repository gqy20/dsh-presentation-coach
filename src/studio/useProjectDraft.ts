import {useEffect,useRef,useState} from 'react'
import {useConfirmation} from '../workspace/progress'
import {read,remove,save} from '../workspace/storage'
import {packPending,pendingKey,sameDeck,unpackPending} from '../workspace/formats'
import {DraftQueue} from './actions'
import {saveDirectory,type Directory} from './directory'
import {prune} from './project-files'
import {Conflict,createProject} from './library'
import {mergeDecks,type Binding,type Project,type Deck} from './model'
import {rememberSource,syncReason} from './source-binding'
import {startMetric,measured} from './performance'

export function message(err:unknown){return err instanceof Error ? err.message : String(err)}
export type DraftState=ReturnType<typeof useProjectDraft>
export function useProjectDraft(initial:Project,folder:Directory|undefined,onSaved:(project:Project)=>void,link:Binding|undefined,position:number){
  const [p,set]=useState(initial)
  const directory=useRef(folder)
  const [folderName,showFolder]=useState(folder?.root.name)
  const [syncError,syncFail]=useState('')
  const [branch,showBranch]=useState('')
  const [incoming,reviewDirectory]=useState<Directory>()
  const writing=useRef(Promise.resolve())
  const [queue]=useState(()=>new DraftQueue(initial))
  const [id,select]=useState(()=>link?.project===p.id && p.draft.pages.some(s=>s.id===link.pages[position-1])?
    link.pages[position-1]:p.draft.pages[0].id)
  const [saveStatus,status]=useState<'已保存'|'保存中…'|'未保存'>('已保存')
  const [saveError,fail]=useState('')
  const [conflict,resolveConflict]=useState<{saved:Project;local:Project;base:Deck}>()
  const [choices,pick]=useState<Record<string,'local'|'saved'>>({})
  const [confirmation,setConfirmation]=useConfirmation()
  const applied=confirmation?.applied?confirmation.text:''

  const [undo,remember]=useState<Deck[]>([])
  const [redo,forward]=useState<Deck[]>([])
  const current=useRef(p)
  const persisted=useRef(p)
  const timeout=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const pendingSave=saveStatus!=='已保存'
  const live=useRef(true)
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  function syncDraft(value:Deck){
    const save=async()=>{
      const base=directory.current
      if(!base||current.current.draft!==value)return
      if(base.deck===value){
        await rememberSource(p.id,base.root,queue.base).catch(()=>syncFail('无法记住关联，请重新授权'))
        return
      }
      if(incoming)return
      const finish=startMetric('sync.write',p.id,value)
      try{
        const next=await saveDirectory(base.root,value,base,()=>directory.current===base&&current.current.draft===value)
        if(directory.current===base){
          directory.current=next;syncFail('');reviewDirectory(undefined)
          await rememberSource(p.id,next.root,queue.base)
        }
        finish(true)
      }catch(error){
        finish(false,{reason:syncReason(error)})
        if(current.current.draft===value&&directory.current)syncFail(message(error))
      }
    }
    writing.current=writing.current.then(save,save)
    return writing.current
  }
  async function flush(value:Project){
    clearTimeout(timeout.current)
    timeout.current=undefined
    status('保存中…')
    try{
      await measured('save',()=>queue.save(value),value.id,value.draft)
      await remove(pendingKey(value.id)).catch(()=>{})
      persisted.current=value
      if(directory.current)await syncDraft(value.draft)
      if(current.current===value){status('已保存');fail('');resolveConflict(undefined);onSaved(value)}
    }catch(e){
      if(e instanceof Conflict && current.current===value){
        pick({})
        resolveConflict({saved:e.saved,local:value,base:persisted.current.draft})
      }
      if(current.current===value){status('未保存');fail(message(e))}
      throw e
    }
  }
  // Recover an edit that was journaled but never committed (crash or forced close).
  useEffect(()=>{
    let mounted=true
    void (async()=>{
      const pending=unpackPending(await read<unknown>(pendingKey(initial.id)))
      if(!pending||!mounted)return
      if(pending.base!==initial.revision){await remove(pendingKey(initial.id));return}
      if(sameDeck(pending.draft,initial.draft)){await remove(pendingKey(initial.id));return}
      const recovered={...initial,draft:pending.draft}
      fail('发现上次未保存的修改，已找回。确认后写入。')
      status('未保存')
      current.current=recovered
      set(recovered)
      select(pending.draft.pages.some(s=>s.id===id)?id:pending.draft.pages[0].id)
      void save(pendingKey(initial.id),packPending(queue.base,recovered.draft)).catch(()=>{})
    })().catch(()=>{})
    return ()=>{mounted=false}
  },[])
  useEffect(()=>{
    const drain=()=>{
      if(timeout.current)void flush(current.current).catch(()=>{})
    }
    const onVisibility=()=>{if(document.hidden)drain()}
    const beforeClose=(event:BeforeUnloadEvent)=>{
      drain()
      if(current.current!==persisted.current){event.preventDefault();event.returnValue=true}
    }
    window.addEventListener('pagehide',drain)
    window.addEventListener('beforeunload',beforeClose)
    document.addEventListener('visibilitychange',onVisibility)
    return ()=>{
      window.removeEventListener('pagehide',drain)
      window.removeEventListener('beforeunload',beforeClose)
      document.removeEventListener('visibilitychange',onVisibility)
      drain()
    }
  },[queue])
  function change(next:Project,track=true) {
    if(track && next.draft!==p.draft){
      remember(prev=>[p.draft,...prev].slice(0,50));forward([])
    }
    const clean=prune(next.draft)
    if(clean!==next.draft)next={...next,draft:clean}
    setConfirmation(undefined);current.current=next;set(next);status('保存中…')
    // Journal first: closing events never carry the final durability guarantee.
    void save(pendingKey(next.id),packPending(queue.base,next.draft)).catch(()=>{})
    clearTimeout(timeout.current)
    timeout.current=setTimeout(()=>void flush(next).catch(()=>{}),160)

  }
  async function settle(kind:'merge'|'copy'|'saved'){
    if(!conflict)return
    const {saved,local}=conflict
    if(kind==='copy'){
      const copy=await createProject({...local.draft,name:local.draft.name+'（副本）'})
      onSaved(copy)
      // The original project keeps the other window's saved draft; the copy holds local edits.
      current.current=saved;persisted.current=saved
      set(saved)
      await remove(pendingKey(local.id)).catch(()=>{})
      resolveConflict(undefined)
      status('已保存')
      setConfirmation({text:'已另存为「'+copy.draft.name+'」'})
      return
    }
    const deck=kind==='saved'?saved.draft:mergeDecks(local.draft,saved.draft,choices,conflict.base)
    const merged={...saved,draft:deck}
    queue.reset(saved.revision)
    resolveConflict(undefined)
    current.current=merged;persisted.current=merged
    set(merged);setConfirmation(undefined)
    if(!deck.pages.some(s=>s.id===id))select(deck.pages[0].id)
    await flush(merged)
  }
  function history(back:boolean){
    const draft=p.draft,idx=Math.max(0,draft.pages.findIndex(page=>page.id===id))
    const from=back?undo:redo, target=from[0]
    if(!target)return
    if(back){remember(from.slice(1));forward([draft,...redo])}
    else{forward(from.slice(1));remember([draft,...undo])}
    change({...p,draft:target},false)
    if(!target.pages.some(t=>t.id===id))select(target.pages[Math.min(idx,target.pages.length-1)].id)
  }
  return {history,p,set,current,persisted,live,id,select,queue,confirmation,setConfirmation,applied,undo,remember,redo,forward,
    saveStatus,saveError,pendingSave,fail,conflict,choices,pick,settle,change,flush,
    directory,folderName,showFolder,branch,showBranch,incoming,reviewDirectory,syncDraft,syncError,syncFail}
}
