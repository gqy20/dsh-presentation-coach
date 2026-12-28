import {useEffect,useRef,useState} from 'react'
import {useConfirmation} from '../workspace/progress'
import {EditJournal,discard,recoveries,type Recovery} from './journal'
import {DraftQueue} from './actions'
import {saveDirectory,type Directory} from './directory'
import {prune} from './project-files'
import {Conflict,createProject} from './library'
import {mergeDecks,taskUndo,type Binding,type Project,type Deck} from './model'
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
  const savedToDisk=useRef<((rapid:boolean)=>void)|undefined>(undefined)
  const [journal]=useState(()=>new EditJournal(initial.id))
  const [recovery,setRecovery]=useState<Recovery[]>([])
  const [queue]=useState(()=>new DraftQueue(initial))
  const [id,select]=useState(()=>link?.project===p.id && p.draft.pages.some(s=>s.id===link.pages[position-1])?
    link.pages[position-1]:p.draft.pages[0].id)
  const [saveStatus,status]=useState<'已保存'|'保存中'|'未保存'>('已保存')
  const [saveError,fail]=useState('')
  const [conflict,resolveConflict]=useState<{saved:Project;local:Project;base:Deck}>()
  const [choices,pick]=useState<Record<string,'local'|'saved'>>({})
  const [confirmation,setConfirmation]=useConfirmation()
  const applied=confirmation?.applied?confirmation.text:''

  const [undo,remember]=useState<Deck[]>(()=>{
    const base=taskUndo(initial)
    return base?[base]:[]
  })
  const [redo,forward]=useState<Deck[]>([])
  const current=useRef(p)
  const persisted=useRef(p)
  const timeout=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const pendingSave=saveStatus!=='已保存'
  const live=useRef(true)
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  function syncDraft(value:Deck,rapid=false){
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
          if(next.root.kind==='managed'&&next.root.id===p.id&&current.current.draft===value&&directory.current===next)
            savedToDisk.current?.(rapid)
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
    status('保存中')
    try{
      await measured('save',()=>queue.save(value),value.id,value.draft)
      // A slower commit must not delete the snapshot of a newer edit.
      if(current.current===value)await journal.clear().catch(()=>{})
      else record(current.current)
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
  function record(value:Project){
    void journal.write(queue.base,value.draft).catch(error=>{
      if(live.current&&current.current===value&&persisted.current!==value)
        fail('恢复记录写入失败，请保留窗口并保存项目或导出 JSON。'+message(error))
    })
  }
  // Reading an old snapshot never replaces ongoing edits or writes over a newer revision.
  useEffect(()=>{
    let mounted=true
    void recoveries(initial,journal.key).then(rows=>{if(mounted)setRecovery(rows)},e=>{
      if(mounted)fail('无法读取恢复记录，已保留原记录。'+message(e))
    })
    return ()=>{mounted=false}
  },[])
  async function recover(entry:Recovery,action:'apply'|'copy'|'discard'){
    if(action==='apply'){
      if(current.current!==persisted.current||queue.base!==entry.pending.base)
        throw Error('项目已有更新，请将恢复稿另存为副本')
      const next={...p,draft:entry.pending.draft}
      change(next)
      if(!next.draft.pages.some(s=>s.id===id))select(next.draft.pages[0].id)
      await flush(current.current)
    }else if(action==='copy'){
      const draft=entry.pending.draft
      const copy=await createProject({...draft,name:draft.name.slice(0,108)+'（恢复副本）'})
      await discard(entry)
      onSaved(copy)
      return
    }
    await discard(entry)
    setRecovery(list=>list.filter(r=>r!==entry))
  }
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
    setConfirmation(undefined);current.current=next;set(next);status('保存中')
    // Journal first: closing events never carry the final durability guarantee.
    record(next)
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
      set(saved);remember([]);forward([])
      await journal.clear().catch(()=>{})
      resolveConflict(undefined)
      status('已保存')
      setConfirmation({text:'已另存为「'+copy.draft.name+'」'})
      return
    }
    const deck=kind==='saved'?saved.draft:mergeDecks(local.draft,saved.draft,choices,conflict.base)
    const merged={...saved,draft:deck}
    queue.reset(saved.revision)
    resolveConflict(undefined)
    current.current=merged;persisted.current=saved
    record(merged)
    set(merged);remember([]);forward([]);setConfirmation(undefined)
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
    // Undo and redo are discrete actions. Do not defer them like keystrokes.
    void flush(current.current).catch(()=>{})
    if(!target.pages.some(t=>t.id===id))select(target.pages[Math.min(idx,target.pages.length-1)].id)
  }
  return {savedToDisk,recovery,recover,history,p,set,current,persisted,live,id,select,queue,confirmation,setConfirmation,applied,undo,remember,redo,forward,
    saveStatus,saveError,pendingSave,fail,conflict,choices,pick,settle,change,flush,
    directory,folderName,showFolder,branch,showBranch,incoming,reviewDirectory,syncDraft,syncError,syncFail}
}
