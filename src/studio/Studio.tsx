import {openDirectory,saveDirectory,pickRoot,gitHead,outputFiles,type Directory} from './directory'
import {changes,prune} from './project-files'
import {clipData,readClip} from './clips'
import {lastSourceEdit} from './source'
import {MultiExport} from './MultiExport'
import {startMetric,measured} from './performance'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { LinkedSource } from './LinkedSource'
import { chooseSource,readSource,type Source } from './source'
import { Hints } from '../workspace/Home'
import { Feedback, useSessionWork, type FeedbackProps } from '../workspace/progress'
import { ExportMenu,FileMenu,Icon,Tool } from './Tools'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useConversation,textOf,type Session } from './Conversation'
import { cleanAssets,read, remove, save, stamp, type Report } from '../workspace/storage'
import { packPending, pendingKey, sameDeck, unpackPending } from '../workspace/formats'
import { createProject, projects, getProject, Conflict } from './library'
import {
  type Page, type Deck, type Project, type Binding, type Layout,
  themes,footers,footerOf,paragraphGaps,pageFonts,layouts,blank,empty,bind,duration,splitPage,lines,noteSeconds,feedback,suggestions,diffDecks,mergeDecks,
  parseMarkdown,checkedPage,heading,sectionPattern,continuation,checkpoint,changePage,markdown,maxPages,uid
} from './model'
import { layout, draftPlanner } from './layout'
import { PageOutline } from './PageOutline'
import { Preview } from './Preview'
import { downloadSource,newDraft, readProject, courseFolders, attachImages, download, ExportCache, type OutputFormat, picture, DraftQueue } from './actions'
import { classify, courseKinds, paperKinds, type Reference } from './course'
import {assetId} from './assets'
import { ScopePicker, type Grant } from './Scope'
import { acknowledge, useStudioPanel } from './launch'
import { applyBatch, checkDeck, type Access } from './batch'

type Props={
  projectId?:string
  session?:Session
  autoApply?:string
  onAutoApplyChange?:(grant:string|undefined)=>void
  feedbackEnabled?:boolean
  onFeedbackChange?:(value:boolean)=>void
  onClose:()=>void
  onRehearse:(draft:Deck,link:Binding)=>Promise<void>
  report?:Report
  link?:Binding
  current?:Deck
  initial:number
}
type Proposal={deck:Deck;index:number;count:number;reason:string;detail?:string;native?:boolean;batch?:number[];followId?:string}
function message(err:unknown){return err instanceof Error ? err.message : String(err)}
// These are already visible as field placeholders; keep them for export blocking,
// but do not repeat them under the preview.
function redundantNotice(text:string){return /(^| · )(请填写标题|请填写正文|请填写项目名)$/.test(text)}
function InputFile({label,accept,multiple,directory,onPick}:{label:string;accept:string;multiple?:boolean;directory?:boolean;onPick:(files:File[])=>void}){
  const input=useRef<HTMLInputElement>(null)
  return <>
    <input ref={input} {...(directory?{webkitdirectory:''}:{})} hidden type="file" aria-label={label+'文件'} accept={accept} multiple={multiple} onChange={e=>{
      const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value=''
      if(files.length)onPick(files)
    }}/>
    <button type="button" className="draft-import" aria-label={label}
      data-tip={label==='导入'?'导入 Markdown / JSON':label} onClick={()=>input.current?.click()}>
      <Icon size={19} name={label==='导入'?'upload':label==='导入课程目录'?'folderIn':'photo'}/>
    </button>
  </>
}

export function Studio(props:Props){
  const [list,setList]=useState<Awaited<ReturnType<typeof projects>>>([])
  const [folderLink,linkFolder]=useState<{id:string;directory:Directory}>()
  const [connection,connect]=useState<{id:string;source:Source}>()
  const [selected,setSelected]=useState<Project>()
  const [courses,chooseCourse]=useState<{files:File[];folders:string[]}>()
  async function importFiles(files:File[],folder?:string){
    const finish=startMetric('import')
    try{
      const deck=await readProject(files,folder)
      const project=await create(deck)
      finish(true,{project,pages:deck.pages.length,images:Object.keys(deck.assets??{}).length})
    }catch(e){finish(false);throw e}
  }
  function importCourse(files:File[],folder?:string){
    if(folder===undefined){
      const folders=courseFolders(files)
      if(folders.length>1){chooseCourse({files,folders});return}
      folder=folders[0]
    }
    chooseCourse(undefined)
    void run(()=>importFiles(files,folder),'读取课程与配图')
  }
  const [busy,setBusy]=useState(true)
  const [operation,describe]=useState('读取本机项目')
  useSessionWork(props.session,'studio',busy?operation:'')
  const [error,setError]=useState('')
  const initialized=useRef(false)
  async function run(fn:()=>Promise<unknown>,name='读取本机项目'){
    describe(name)
    setError('');setBusy(true)
    try{await fn()}catch(e){setError(message(e))}finally{setBusy(false)}
  }
  useEffect(()=>{
    if(initialized.current)return
    initialized.current=true
    void run(async()=>{
      const entries=await projects()
      setList(entries)
      if(props.projectId==='new'){await create(empty());return}
      const id=props.projectId==='choose'?undefined:props.projectId??props.link?.project??(props.session?sessionStorage.getItem('ppt-project:'+props.session.sessionId):entries[0]?.id)
      if(id) setSelected(await getProject(id))
    })
  },[])
  useEffect(()=>{
    if(props.session&&selected)sessionStorage.setItem('ppt-project:'+props.session.sessionId,selected.id)
  },[props.session,selected?.id])
  const [generated,generatedId]=useState<string>()
  const [creation,stage]=useState<Deck>()
  const blocked=useRef(false)
  async function create(d:Deck,source?:Source,generated=false,directory?:Directory){
    const p=await createProject(d,generated?'会话创建':undefined)
    generatedId(generated?p.id:undefined)
    linkFolder(directory?{id:p.id,directory}:undefined)
    connect(source?{id:p.id,source}:undefined)
    setSelected(p); setList(await projects())
    return p.id
  }
  useStudioPanel(!busy?props.session?.sessionId:undefined,async command=>{
    if(command.kind==='open')return '已打开本会话的 PPT 制作。新建整稿可继续调用 create。'
    if(blocked.current||creation||courses)throw Error('当前有未保存修改或待确认候选，请先处理')
    const finish=startMetric('import')
    describe('正在创建汇报')
    setError('')
    setBusy(true)
    try{
      const deck=command.media?await attachImages(command.deck,ref=>{
        const bytes=command.media?.[ref]
        if(!bytes)return
        const type=/\.mp4$/i.test(ref)?'video/mp4':/\.mp3$/i.test(ref)?'audio/mpeg':/\.png$/i.test(ref)?'image/png':/\.svg$/i.test(ref)?'image/svg+xml':'image/jpeg'
        return new File([Uint8Array.from(atob(bytes),char=>char.charCodeAt(0))],ref,{type})
      },true):command.deck
      checkDeck(deck)
      if(!props.autoApply){
        stage(deck)
        finish(true,{pages:deck.pages.length})
        return '整稿候选已送达右栏，待确认创建，尚未保存。'
      }
      const project=await create(deck,undefined,true)
      finish(true,{project,pages:deck.pages.length})
      return '已在右栏新建并保存 '+deck.pages.length+' 页，已保留初始版本。'
    }catch(e){finish(false);throw e}finally{setBusy(false)}
  })
  const picker=<div className="draft-picker">
    {list.length>0&&<label>本机项目<select aria-label="切换项目" value={selected?.id??''} onChange={e=>{
      const id=e.currentTarget.value
      void run(async()=>{const item=await getProject(id);linkFolder(undefined);connect(undefined);generatedId(undefined);setSelected(item)})
    }}>
      {!selected && <option value="" disabled>本机项目</option>}
      {list.map(it=><option key={it.id} value={it.id}>{it.id===selected?.id ? selected.draft.name : it.name}</option>)}
    </select></label>}
    <MultiExport list={list} current={selected}/>
    <div className="draft-entry-actions">
    <button className="draft-new" onClick={()=>void run(()=>create(empty()))}><Icon name="add"/>新建项目</button>
    <InputFile label="导入" accept=".md,.json" multiple onPick={files=>void run(()=>importFiles(files),'导入汇报')}/>
    <InputFile label="导入课程目录" accept="" directory multiple onPick={files=>importCourse(files)}/>
    </div>
    <button disabled={busy} onClick={()=>void run(async()=>{
      try{
        const directory=await openDirectory(await pickRoot())
        await create(directory.deck,undefined,false,directory)
      }catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))throw error}
    },'打开双向同步目录')}>打开源稿目录（双向同步）</button>
    <button title="打开为独立项目，制作期间自动读取文件改动" onClick={()=>void run(async()=>{
      try{const source=await chooseSource();await create(source.deck,source)}
      catch(e){if(!(e instanceof DOMException && e.name==='AbortError'))throw e}
    },'关联 Markdown')}><Icon name="link"/>关联 Markdown</button>
    {props.current&&!props.link&&<button title="只提取已识别的文字和备注，图片、样式与动画不会复制"
      onClick={()=>void run(()=>create(props.current!))}>从课件提取文字</button>}
  </div>
  function drop(event:React.DragEvent){
    event.preventDefault()
    if(busy||selected)return
    const items=Array.from(event.dataTransfer.items).filter(item=>item.kind==='file')
    if(!items.length)return
    // Handle acquisition must begin during the drop event's transient activation.
    const handles=items.map(item=>(item as DataTransferItem & {
      getAsFileSystemHandle?:()=>Promise<FileSystemFileHandle|null>
    }).getAsFileSystemHandle?.())
    void run(async()=>{
      const files=await Promise.all(handles)
      const valid=files.filter((f):f is FileSystemFileHandle=>f?.kind==='file')
      if(valid.length!==items.length)throw Error('无法关联，请用文件菜单导入 Markdown')
      const source=await readSource(valid)
      await create(source.deck,source)
    },'关联 Markdown')
  }
  const feedback={progress:busy?operation:'',error,dismiss:()=>setError('')}
  return <div className="draft-studio" onDragOver={event=>event.preventDefault()} onDrop={drop}>
    <Hints/>
    {(!selected||creation)&&<Feedback {...feedback}/>}
    {creation&&<div className="draft-diff" role="region" aria-label="整稿候选">
      <div className="draft-row draft-decision"><h2>{creation.name} · {creation.pages.length} 页</h2>
        <button disabled={busy} onClick={()=>stage(undefined)}>取消</button>
        <button disabled={busy} onClick={()=>void run(async()=>{await create(creation,undefined,true);stage(undefined)})}>确认创建</button>
      </div>
      {creation.pages.map((page,index)=><Preview key={page.id} deck={creation} index={index}/>)}
    </div>}
    {courses&&<div className="draft-row layout-result" role="group" aria-label="选择课程">
      <strong>选择课程</strong>
      {courses.folders.map(folder=><button key={folder} onClick={()=>importCourse(courses.files,folder)}>{folder}</button>)}
      <button onClick={()=>chooseCourse(undefined)}>取消</button>
    </div>}
    {!creation&&(selected?<Editor key={selected.id} folder={folderLink?.id===selected.id?folderLink.directory:undefined} feedbackProps={feedback} generated={generated===selected.id} blocked={blocked} source={connection?.id===selected.id?connection.source:undefined} detach={()=>connect(undefined)} {...props} p={selected} busy={busy} run={run} picker={picker}
       onSaved={item=>{
         setSelected(item)
         setList(prev=>prev.map(e=>e.id===item.id?{...e,name:item.draft.name}:e))
       }}/>:
    <div className="draft-welcome">
      {!props.session&&<button aria-label="返回演讲" onClick={props.onClose}>‹ 返回演讲</button>}
      {!busy&&<>
        <div className="draft-welcome-mark"><Icon name="play" size={26}/></div>
        <h1>制作汇报</h1>
        {picker}
        <small>也可拖入 Markdown 以关联源文件</small>
        <p>{props.session?'当前页将关联到左侧对话。':'在会话右栏打开「PPT 制作」即可对话改稿。'}</p>
      </>}
    </div>)}
  </div>
}
type EditorProps=Props & {
  feedbackProps:FeedbackProps
  generated:boolean;blocked:React.MutableRefObject<boolean>
  folder?:Directory; p:Project; busy:boolean; picker:React.ReactNode; source?:Source;detach:()=>void
  onSaved:(p:Project)=>void; run:(fn:()=>Promise<void>,name?:string)=>Promise<void>
}
function Editor({folder,source,detach,session,autoApply,onAutoApplyChange,feedbackEnabled,onFeedbackChange,p:initial,initial:position,report,link,onClose,onRehearse,busy,picker,onSaved,run,generated,blocked,feedbackProps}:EditorProps){
  const bodyId=useId()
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
  const fields=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(session)return
    fields.current?.parentElement?.querySelector('.draft-pages [aria-current=page]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[id,session])
  const [tab,setTab]=useState<'edit'|'review'|'versions'>(report?.studio?.project===initial.id?'review':'edit')
  const [proposal,preview]=useState<Proposal>()
  const [compare,setCompare]=useState<'prior'|'next'|'both'>('next')
  const [generation,reset]=useState(0)
  const [grant,setGrant]=useState<Grant>({scope:generated?'all':'page'})
  const [expanded,expand]=useState(!session||report?.studio?.project===initial.id)
  useEffect(()=>{
    if(fields.current)fields.current.scrollTop=0
  },[tab,expanded,session])
  // Desktop reserves a scrollbar gutter in the editor, while the Web shell may overlay it.
  useEffect(()=>{
    const panel=fields.current
    if(!session||!expanded||proposal||!panel)return
    const align=()=>{
      const gutter=(panel.offsetWidth-panel.clientWidth)+'px'
      if(panel.style.getPropertyValue('--scrollbar')!==gutter)panel.style.setProperty('--scrollbar',gutter)
    }
    align()
    const observer=new ResizeObserver(align)
    observer.observe(panel)
    return ()=>observer.disconnect()
  },[session,expanded,proposal])
  const [saveStatus,status]=useState<'已保存'|'保存中…'|'未保存'>('已保存')
  const [saveError,fail]=useState('')
  const [conflict,resolveConflict]=useState<{saved:Project;local:Project;base:Deck}>()
  const [choices,pick]=useState<Record<string,'local'|'saved'>>({})
  const [confirmation,setConfirmation]=useState<{text:string;applied?:boolean}>()
  const applied=confirmation?.applied?confirmation.text:''

  const [undo,remember]=useState<Deck[]>([])
  const [redo,forward]=useState<Deck[]>([])
  const current=useRef(p)
  const persisted=useRef(p)
  const timeout=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const draft=p.draft, idx=Math.max(0,draft.pages.findIndex(s=>s.id===id)), page=draft.pages[idx]
  const speech=feedback(report,p.id,page.id)
  const checks=suggestions(speech)
  const original=link?.project===p.id ? p.versions.find(v=>v.id===link.version):undefined
  const total=draft.pages.reduce((sum,x)=>sum+x.seconds,0)
  const [planner]=useState(()=>draftPlanner())
  const [epoch,refresh]=useState(0)
  const {sections,results,errors:allInvalid}=useMemo(()=>planner(draft,idx),[planner,draft,idx,epoch])
  const audit=results[idx].sheet!
  const invalid=allInvalid.filter(error=>!redundantNotice(error))
  const shownErrors=audit.errors.filter(error=>!redundantNotice(error))
  const outline=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(session || proposal || !outline.current)return
    const root=outline.current
    // Seed each thumbnail only on first visibility, never refresh the whole stack on edits.
    const observer=new IntersectionObserver(entries=>{
      let changed=false
      for(const entry of entries){
        if(!entry.isIntersecting)continue
        const index=Number((entry.target as HTMLElement).dataset.index)
        observer.unobserve(entry.target)
        if(!results[index]?.sheet && current.current.draft===draft){
          planner(draft,index)
          changed=true
        }
      }
      if(changed)refresh(n=>n+1)
    },{root})
    for(const element of root.querySelectorAll<HTMLElement>('button[data-index]')){
      if(!results[Number(element.dataset.index)].sheet)observer.observe(element)
    }
    return ()=>observer.disconnect()
  },[draft,session,proposal,planner,results])
  function formatAll(){
    const finish=startMetric('layout',p.id,draft)
    const all=planner(draft,idx,true)
    finish(!all.errors.length)
    refresh(n=>n+1)
    setConfirmation({text:all.errors.length?'全稿检查 · '+all.errors.length+' 处待调整':'已重排 '+draft.pages.length+' 页'})
  }
  useEffect(()=>{
    if(!confirmation)return
    const timer=setTimeout(()=>setConfirmation(undefined),confirmation.applied?2200:2800)
    return ()=>clearTimeout(timer)
  },[confirmation])
  useSessionWork(session,'candidate',proposal?proposal.reason+' · 改稿待确认':'','attention')
  const pendingSave=saveStatus!=='已保存'
  blocked.current=!!incoming||!!syncError||pendingSave||!!proposal||!!conflict
  const revision=useMemo(()=>uid(),[draft,generation,grant])
  const snapshots=useMemo(()=>grant.scope==='page'?undefined:draft.pages.flatMap((item,index)=>
    grant.scope==='all'||grant.ids?.includes(item.id)?[{...textOf(item),number:index+1,section:sections[index],
      clip:item.clip,course:item.course,source:item.source,hasPicture:!!item.picture||!!item.course?.images.some(image=>image.role==='figure')}]:[]),[draft,grant,sections])
  const selectedIndex=proposal?.native?proposal.index:
    grant.scope==='selected'&&!grant.ids?.includes(page.id)&&snapshots?.length?snapshots[0].number-1:idx
  const active=draft.pages[selectedIndex]
  const access:Access={scope:grant.scope,numbers:snapshots?.map(row=>row.number)??[selectedIndex+1]}
  const binding=useConversation(session,{
    scope:grant.scope,snapshots,theme:draft.theme,footer:footerOf(draft),
    project:p.id,revision,pageId:active.id,index:selectedIndex,total:draft.pages.length,section:sections[selectedIndex],
    name:draft.name,page:textOf(active),clip:active.clip,course:active.course,hasPicture:!!active.picture||!!active.course?.images.some(item=>item.role==='figure'),source:active.source,autoApply,feedback:feedbackEnabled,
    candidate:proposal?.native?proposal.deck.pages.slice(proposal.index,proposal.index+proposal.count).map(textOf):undefined,
    remarks:tab==='review'?feedback(report,p.id,active.id).slice(-6).map(l=>[l.text,l.question,...suggestions([l]).map(c=>c.text)].filter(Boolean).join(' · ')).join('\n'):undefined
  },busy||!!incoming||!!syncError||pendingSave||!!proposal?.batch||!!(proposal&&!proposal.native)||!access.numbers.length||!sectionPattern.test(sections[selectedIndex]),answer=>{
    if(answer.batch&&answer.receipt&&session){
      void acknowledge(session.sessionId,answer.receipt,async()=>{
        if(answer.project!==p.id||answer.revision!==revision||current.current!==p||busy||pendingSave||proposal||
          answer.access?.scope!==access.scope||answer.access.scope!=='page'&&answer.access.numbers.join()!==access.numbers.join()||
          draft.pages[answer.index]?.id!==answer.pageId)
          throw Error('项目、版本或授权范围已变化，请重新发送')
        if(answer.format){
          if(access.scope!=='all')throw Error('需要整份项目授权')
          return output(answer.format,true)
        }
        const imported:NonNullable<Deck['assets']>=Object.create(null)
        if(answer.media)for(const [ref,bytes] of Object.entries(answer.media)){
          if(!bytes)throw Error('没有找到配图')
          if(/\.mp[34]$/i.test(ref)){imported[ref]=clipData(ref,bytes);continue}
          const type=/\.png$/i.test(ref)?'image/png':/\.svg$/i.test(ref)?'image/svg+xml':'image/jpeg'
          imported[ref]=await picture(new File([Uint8Array.from(atob(bytes),char=>char.charCodeAt(0))],ref,{type}),1800)
        }
        if(!live.current||current.current!==p||scopeNow.current!==grant||autoNow.current!==autoApply)throw Error('项目或权限已变化，请重新发送')
        const {deck,followId}=await measured('batch',async()=>applyBatch(draft,answer.batch!,access.scope==='page'?{scope:'page',numbers:[answer.index+1]}:access,answer.media?imported:undefined),p.id,draft)
        const allPages=draft.name!==deck.name||draft.theme!==deck.theme||draft.footer!==deck.footer||draft.pages.length!==deck.pages.length
        const batch=Array.from({length:Math.max(deck.pages.length,draft.pages.length)},(_,index)=>index)
          .filter(index=>allPages||draft.pages[index]!==deck.pages[index])
        if(!batch.length)throw Error('本次提交没有变化')
        const detail=[draft.name!==deck.name&&'项目名 · '+deck.name,draft.theme!==deck.theme&&'主题 · '+themes[deck.theme],
          draft.footer!==deck.footer&&'页脚 · '+footers[footerOf(deck)],answer.batch!.insert?.length&&'新增 '+answer.batch!.insert.length+' 页',
          answer.batch!.delete?.length&&'删除原第 '+answer.batch!.delete.join('、')+' 页',answer.batch!.order&&'调整顺序',
          answer.batch!.updates?.length&&'改写原第 '+answer.batch!.updates.map(item=>item.number).join('、')+' 页'].filter(Boolean).join('　')
        const result:Proposal={deck,index:0,count:deck.pages.length,reason:'批量改稿 · '+deck.pages.length+' 页',native:true,batch,detail,followId}
        if(autoApply&&answer.autoApply===autoApply){
          await saveNative(result,true)
          if(directory.current&&directory.current.deck!==result.deck)return '仅已保存到本机，源稿目录同步暂停，请在右栏处理。'
          return '整批已保存，共 '+deck.pages.length+' 页，已保留修改前版本，可一次撤销。'
        }
        setCompare('both');preview(result)
        return '整批候选已送达，等待讲者确认，尚未写入。'
      }).catch(()=>fail('无法发送保存回执，请核对当前版本'))
      return
    }
    if(answer.project!==p.id || answer.revision!==revision || current.current.draft!==draft)return
    const original=draft.pages[answer.index]
    if(!original || original.id!==answer.pageId)return
    try{
      const pages=answer.pages.map((next,i)=>{
        const base=i?{...continuation(original),source:original.source}:original
        return {...checkedPage(next,base),seconds:next.seconds}
      })
      const result={deck:changePage(draft,original,pages),index:answer.index,count:pages.length,
        reason:answer.reason,native:true,followId:pages.at(-1)!.id}
      if(original.layout==='course'){
        const audit=layout(result.deck,answer.index)
        if(audit.errors.length)throw Error(audit.errors[0])
      }
      if(autoApply&&answer.autoApply===autoApply){
        accept(result,true)
      }else{
        setCompare('next')
        preview(result)
      }
    }catch(e){fail(message(e))}
  })
  function syncDraft(value:Deck){
    const save=async()=>{
      const base=directory.current
      if(!base||base.deck===value||current.current.draft!==value)return
      try{
        const next=await saveDirectory(base.root,value,base,()=>directory.current===base&&current.current.draft===value)
        if(directory.current===base){directory.current=next;syncFail('');reviewDirectory(undefined)}
      }catch(error){
        if(directory.current===base&&current.current.draft===value)syncFail(message(error))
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
  function edit(diff:Partial<Deck>){change({...p,draft:{...draft,...diff}})}
  const previewMetric=useRef<ReturnType<typeof startMetric>|undefined>(undefined)
  useEffect(()=>{
    const finish=previewMetric.current
    if(!finish)return
    previewMetric.current=undefined
    requestAnimationFrame(()=>finish(true))
  },[draft])
  function update(diff:Partial<Page>){
    previewMetric.current=startMetric('preview',p.id,draft)
    edit(changePage(draft,page,[newDraft(page,diff)]))
  }
  const figures=page.course?.images.filter(item=>item.role==='figure')??[]
  function chooseKind(kind:keyof typeof courseKinds){
    const course={...page.course,kind,images:page.course?.images??[]}
    if(!kind.startsWith('figure-')||!page.picture||figures.length)return update({layout:'course',course})
    const ref='assets/'+crypto.randomUUID()+(page.picture.data.startsWith('data:image/png')?'.png':'.jpg')
    const assets={...draft.assets,[ref]:page.picture}
    const next=newDraft(page,{layout:'course',picture:undefined,course:{...course,images:[...course.images,{role:'figure',ref}]}})
    edit({...changePage(draft,page,[next]),assets})
  }
  function setFigures(images:Reference[],assets=draft.assets){
    if(!page.course)return
    if(page.course.images.filter(item=>item.role!=='figure').length+images.length>32)throw Error('页面素材超过上限')
    const course={...page.course,images:[...page.course.images.filter(item=>item.role!=='figure'),...images]}
    const next=changePage(draft,page,[{...page,course,picture:undefined}])
    const used=new Set(next.pages.flatMap(item=>[...(item.course?.images.map(image=>image.ref)??[]),item.clip,item.imageRef]))
    const kept=assets===draft.assets&&Object.keys(assets??{}).every(ref=>used.has(ref))?assets:assets&&Object.fromEntries(Object.entries(assets).filter(([ref])=>used.has(ref)))
    if(Object.values(kept??{}).reduce((sum,pic)=>sum+pic.data.length,0)>35e6)throw Error('图片合计过大，请缩小后重试')
    edit({...next,assets:kept})
  }
  async function addFigures(files:File[],replace?:number){
    const assets={...draft.assets},images=figures.slice()
    if(files.length+images.length-(replace===undefined?0:1)>6)throw Error('每组最多六张图')
    for(const file of files){
      const pic=await picture(file,2400)
      const ref='assets/'+await assetId(pic)+(pic.data.startsWith('data:image/png')?'.png':'.jpg')
      assets[ref]=pic
      if(replace===undefined)images.push({role:'figure',ref})
      else images[replace]={...images[replace],ref}
    }
    if(current.current.draft!==draft)throw Error('页面已更新，请重新添加图片')
    setFigures(images,assets)
  }
  function go(target:string){select(target)}
  function followEdit(next:Deck,followId?:string){
    if(followId){
      go(followId)
      const grid=binding.anchor.current?.querySelector('.draft-grid')
      if(grid)grid.scrollTop=0
    }else if(!next.pages.some(item=>item.id===page.id)){
      go(next.pages[Math.min(idx,next.pages.length-1)].id)
    }
  }
  function navigatePages(event:KeyboardEvent<HTMLDivElement>){
    if(!session||proposal||busy||event.defaultPrevented||event.nativeEvent.isComposing||
      event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return
    const target=event.target
    if(!(target instanceof Element)||!event.currentTarget.contains(target)||
      target.closest('input, textarea, select, [contenteditable], [role="combobox"], [role="tablist"], [role="menu"]'))return
    const previous=event.key==='ArrowLeft'||event.key==='ArrowUp'
    const next=event.key==='ArrowRight'||event.key==='ArrowDown'
    if(!previous&&!next)return
    event.preventDefault()
    event.stopPropagation()
    const destination=draft.pages[idx+(previous?-1:1)]
    if(destination)go(destination.id)
  }
  function move(delta:number){
    const pages=[...draft.pages]
    pages.splice(idx,1);pages.splice(idx+delta,0,page)
    edit({pages})
  }
  function insert(copy:boolean){
    const next=copy?continuation(page,true):blank()
    edit(changePage(draft,page,[page,next]));go(next.id);setTab('edit')
  }
  function propose(changes:Page[],reason:string,detail?:string){
    if(draft.pages.length+changes.length-1>maxPages)throw Error('拆分后超过 100 页上限')
    preview({deck:changePage(draft,page,changes),reason,detail,index:idx,count:changes.length})
  }
  function accept(result:Proposal,automatic=false){
    if(result.native){void saveNative(result,automatic).catch(()=>{});return}
    const before=checkpoint(p,'修改前')
    const after=checkpoint({...before,draft:result.deck},result.reason)
    change(after)
    preview(undefined)
    go(result.deck.pages[result.index].id)
    setTab('edit')
  }
  async function saveNative(result:Proposal,automatic:boolean){
    const before=checkpoint(p,result.batch?'批量修改前':'修改前')
    const next=checkpoint({...before,draft:result.deck},(automatic?'自动应用 · ':'')+result.reason)
    let saved=false
    await run(async()=>{
      if(pendingSave||current.current!==p)throw Error('项目已变化，请重新发送')
      await queue.save(next)
      saved=true
      persisted.current=next;current.current=next;set(next);onSaved(next)
      if(directory.current)await syncDraft(next.draft)
      remember(previous=>[draft,...previous].slice(0,50));forward([])
      followEdit(next.draft,result.followId)
      if(!automatic)setTab('edit')
      preview(undefined)
      setConfirmation({applied:true,text:result.batch?'整批已保存，可一次撤销。':automatic?'第 '+(result.index+1)+' 页已自动应用，可撤销。':'改稿已保存，可撤销。'})
    },'保存会话改稿')
    if(!saved)throw Error('改稿写入失败，请核对项目版本或本地存储。')
  }
  const [cache]=useState(()=>new ExportCache())
  const [exporting,showExport]=useState('')
  const exportingRef=useRef(false)
  const [exportError,setExportError]=useState('')
  useSessionWork(session,'export',exporting||(exportError?'导出未完成':''),exporting?'running':'attention')
  const live=useRef(true)
  const autoNow=useRef(autoApply)
  autoNow.current=autoApply
  const scopeNow=useRef(grant)
  scopeNow.current=grant
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  function adopt(next:Directory){
    const before=checkpoint(current.current,'目录更新前')
    const previous=parseMarkdown(directory.current!.text)
    directory.current=next
    syncFail('');reviewDirectory(undefined)
    change(checkpoint({...before,draft:next.deck},'同步源稿'))
    followEdit(next.deck,lastSourceEdit(previous,parseMarkdown(next.text)))
  }
  useEffect(()=>{
    if(!folderName||busy||pendingSave||proposal||conflict||incoming||exporting)return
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
  },[folderName,p,busy,pendingSave,proposal,conflict,incoming,exporting])
  function disconnect(){directory.current=undefined;showFolder(undefined);syncFail('');reviewDirectory(undefined);showBranch('')}
  async function saveAsFolder(){
    try{
      const root=await pickRoot()
      const next=await saveDirectory(root,draft,undefined,()=>current.current===p&&live.current)
      directory.current=next;showFolder(root.name);showBranch('');syncFail('');reviewDirectory(undefined)
      change(checkpoint(p,'另存源稿目录'),false)
    }catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))throw error}
  }
  async function play(){
    if(!draft.name.trim())throw Error('请填写项目名')
    if(audit.errors.length)throw Error('第 '+(idx+1)+' 页 · '+audit.errors[0])
    const next=checkpoint(p,'进入试讲')
    if(next!==p||pendingSave){current.current=next;set(next);await flush(next)}
    await onRehearse(next.draft,bind(next))
  }
  async function output(format:OutputFormat,agent=false){
    if(exportingRef.current)throw Error('正在导出')
    exportingRef.current=true
    const label=format==='both'?'PPT + PDF':format.toUpperCase()
    showExport('生成 '+label);setExportError('')
    const finish=startMetric('export.'+format,p.id,draft)
    const stats:Record<string,string|number|boolean>={revision:queue.base}
    try{
      if(!draft.name.trim())throw Error('请填写项目名')
      const start=performance.now()
      const full=planner(draft,idx,true)
      stats.layoutMs=performance.now()-start
      if(full.errors.length)throw Error(full.errors[0])
      const files=await cache.build(draft,full.results.map(row=>row.sheet!),format,stats)
      if(!live.current||current.current.draft!==draft||agent&&scopeNow.current!==grant)throw Error('项目或权限已变化，请重新导出')
      const next=checkpoint(current.current,'导出 '+label)
      if(next!==current.current||pendingSave){
        current.current=next;set(next);await flush(next)
      }
      if(!live.current||current.current.draft!==draft||agent&&scopeNow.current!==grant)throw Error('项目或权限已变化，请重新导出')
      if(directory.current){
        const base=directory.current
        if(base.deck!==draft&&!sameDeck(base.deck,draft)||await openDirectory(base.root,base)!==base)throw Error('源稿尚未同步，请先处理目录冲突')
        await outputFiles(base,files)
        finish(true,stats)
        setConfirmation({text:label+' 已写入 dist/'})
        return label+' 已写入源稿目录的 dist/'
      }
      for(const file of files)download(draft,file,'.'+file.name.split('.').pop())
      const status=stats.imageOnly?'已触发下载，PDF 为图片版，文字不可复制':'已触发 '+label+' 下载'
      if(stats.imageOnly)setConfirmation({text:status})
      finish(true,stats)
      return status
    }catch(error){
      finish(false,stats);setExportError(message(error));throw error
    }finally{exportingRef.current=false;showExport('')}
  }
  function history(back:boolean){
    const from=back?undo:redo, target=from[0]
    if(!target)return
    if(back){remember(from.slice(1));forward([draft,...redo])}
    else{forward(from.slice(1));remember([draft,...undo])}
    change({...p,draft:target},false)
    if(!target.pages.some(t=>t.id===id))go(target.pages[Math.min(idx,target.pages.length-1)].id)
  }
  const notesField=<label className="draft-notes">
          <span className="draft-notes-head">讲稿
            <small title="按每分钟 180 字估算，右侧为计划时长" data-over={noteSeconds(page)>page.seconds}>
              <Icon name="clock" size={14}/>{page.notes.trim()&&<>预计 {stamp(noteSeconds(page)*1000)} · </>}计划 {stamp(page.seconds*1000)}
            </small>
          </span>
          <textarea aria-label="讲者备注" value={page.notes} maxLength={16000} rows={4} placeholder="写下这页要讲的话" onChange={e=>update({notes:e.target.value})}/>
        </label>
  const beforeIndex=proposal?.native?proposal.index:idx
  const before=draft.pages[beforeIndex]
  const after=proposal?.deck.pages[proposal.index]
  const autoApplySwitch=onAutoApplyChange&&<label className="draft-auto-apply"
    title="自动应用 · 仅限本会话发送时授权的范围">
    <input type="checkbox" role="switch" checked={!!autoApply} aria-label="自动应用"
      aria-description="默认开启。仅在发送时授权的范围内自动应用，保留改前版本并可撤销"
      onChange={event=>onAutoApplyChange(event.currentTarget.checked?uid():undefined)}/>
    <span className="draft-auto-label" aria-hidden="true">自动应用</span>
    <span className="draft-auto-short" aria-hidden="true">自动</span>
  </label>
  const feedbackSwitch=onFeedbackChange&&<label className="draft-auto-apply"
    title="允许反馈 · 仅本会话">
    <input type="checkbox" role="switch" checked={!!feedbackEnabled} aria-label="允许反馈"
      aria-description="默认开启。允许会话智能体把发现的问题提交到本机反馈收件箱"
      onChange={event=>onFeedbackChange(event.currentTarget.checked)}/>
    <span className="draft-auto-label" aria-hidden="true">允许反馈</span>
    <span className="draft-auto-short" aria-hidden="true">反馈</span>
  </label>
  return <div ref={binding.anchor} onKeyDown={navigatePages} className={'draft-editor'+(session?' draft-native':'')+(expanded?' expanded':'')}>
    {!proposal&&<header className="draft-toolbar">
      {!session&&<Tool icon="left" label="返回演讲" disabled={busy} onClick={()=>void run(async()=>{
        if(pendingSave)await flush(p)
        onClose()
      })}/>}
      <FileMenu disabled={busy}>
        <fieldset disabled={pendingSave}>{picker}</fieldset>
        <div className="draft-pop-group">
          <label className="draft-footer-choice">全稿页脚
            <select value={footerOf(draft)} onChange={event=>edit({footer:event.target.value as Deck['footer']})}>
              {Object.entries(footers).map(([key,label])=><option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <button onClick={()=>{change(checkpoint(p,'手动保存'),false);setTab('versions');expand(true)}}>存为版本</button>
          {!source&&<button disabled={pendingSave} onClick={()=>void run(saveAsFolder,'保存源稿目录')}>另存并双向同步 <small>选择空目录</small></button>}
          {folderName&&<button onClick={()=>void run(async()=>{try{showBranch(await gitHead(directory.current!.root))}catch{throw Error('未识别到可读取的 Git 分支')}})}>查看 Git 分支</button>}
          <button disabled={pendingSave||!!exporting} onClick={()=>void run(async()=>{
            const count=await cleanAssets()
            cache.clear();setConfirmation({text:'已清空导出缓存，清理 '+count+' 份未引用素材'})
          },'清理本地缓存')}>清理缓存与未引用素材 <small>仅插件存储</small></button>
          <button onClick={()=>void run(()=>downloadSource(draft),'打包源稿与素材')}>导出源稿包 <small>ZIP · Markdown 与素材</small></button>
          <button aria-label="导出项目" onClick={()=>download(draft,JSON.stringify(draft),'.json')}>导出项目 <small>JSON · 含配图</small></button>
          <button aria-label="导出 Markdown" onClick={()=>download(draft,markdown(draft),'.md')}>导出 Markdown <small>仅文字</small></button>
        </div>
      </FileMenu>
      <input className="draft-name" aria-label="项目名" title={draft.name+' · 点击重命名'} disabled={busy}
        placeholder="项目名" maxLength={120} value={draft.name} onChange={e=>edit({name:e.target.value})}/>
      <span className="draft-state" role="status" aria-label={saveStatus} title={applied||saveStatus}
        data-applied={!!applied&&saveStatus==='已保存'}>
        {saveStatus==='保存中…'?<i className="draft-saving" aria-hidden="true"/>:
          saveStatus==='未保存'?<Icon name="warning"/>:<Icon name="tick" size={14}/>}
        <span className="sr-only">{applied}</span>
      </span>
      <div className="draft-actions">
        {session&&<ScopePicker draft={draft} grant={grant} change={setGrant}/>}
        {autoApplySwitch}
        {feedbackSwitch}
        <ExportMenu disabled={busy||!!exporting} onExport={format=>void output(format).catch(()=>{})}/>
        <Button size="sm" className="draft-primary" aria-label="进入试讲" variant="primary" disabled={busy}
          icon={<Icon name="play"/>} onClick={()=>void run(play,'准备试讲')}>试讲</Button>
      </div>
    </header>}
    {folderName&&<div className="draft-source" aria-label="源稿目录">
      <span role="status">{folderName}{branch?' · '+branch:''} · {incoming?(directory.current?.deck!==draft?'目录与本地均有修改':'目录删除了页面'):syncError?'仅本机保存 · '+syncError:pendingSave?'同步中':'双向同步'}</span>
      {incoming?<button disabled={busy||pendingSave||!!proposal} onClick={()=>void run(async()=>{
        const latest=await openDirectory(incoming.root,incoming)
        if(latest!==incoming||current.current!==p){reviewDirectory(latest);throw Error('内容再次变化，请核对后确认')}
        adopt(latest)
      })}>采用目录并保留旧稿</button>:syncError&&<button disabled={busy||pendingSave} onClick={()=>void syncDraft(draft)}>重试</button>}
      <button disabled={busy||pendingSave} onClick={disconnect}>{incoming?'保留本地并断开':'断开'}</button>
    </div>}
    {source&&<LinkedSource source={source} draft={draft} blocked={busy||!!proposal||pendingSave||current.current!==p}
      detach={detach} apply={(next,manual,followId)=>{
        const prior=manual?checkpoint(current.current,'外部更新前'):current.current
        change({...prior,draft:next})
        followEdit(next,session?followId:undefined)
      }}/>}
    <Feedback {...feedbackProps} progress={feedbackProps.progress||exporting} result={confirmation?.applied?undefined:confirmation?.text}
      error={(!conflict&&saveError)||exportError||feedbackProps.error}
      dismiss={()=>{fail('');setExportError('');feedbackProps.dismiss()}}
      retry={!conflict&&saveError&&saveStatus==='未保存'?()=>void run(()=>flush(p),'重试保存'):undefined}/>
    {conflict&&<section className="draft-conflict" aria-label="版本冲突">
      <div className="draft-row draft-decision"><h2>另一窗口更新了此项目</h2>
        <Button size="sm" variant="primary" className="draft-primary" onClick={()=>void run(()=>settle('merge'),'合并保存')}>合并保存</Button>
        <Button size="sm" onClick={()=>void run(()=>settle('copy'),'另存副本')}>另存副本</Button>
        <Button size="sm" onClick={()=>void run(()=>settle('saved'),'采用已保存稿')}>采用已保存稿</Button>
      </div>
      <p className="draft-detail">逐页选择保留哪一边；未勾选差异页时默认保留本地修改。另存副本会新建项目，原项目保持不变。</p>
      {diffDecks(conflict.local.draft,conflict.saved.draft,conflict.base).map(diff=><div key={diff.id} className="draft-change">
        <span>{diff.kind==='changed'?'两边都改过':diff.kind==='local-only'?'仅本地新增':'仅已保存稿有'}</span>
        <span>{diff.title||'（无标题）'}</span>
        {diff.kind==='changed'?<label>
          <select aria-label={'选择保留 · '+(diff.title||diff.id)} value={choices[diff.id]??'local'}
            onChange={event=>{
              const choice=event.currentTarget.value as 'local'|'saved'
              pick(prev=>({...prev,[diff.id]:choice}))
            }}>
            <option value="local">保留本地</option>
            <option value="saved">保留已保存</option>
          </select>
        </label>:<span>{diff.kind==='local-only'?'并入合并结果':'默认保留'}</span>}
      </div>)}
    </section>}

    {proposal ?
      <div className="draft-diff">
        <div className="draft-row draft-decision"><h2>{proposal.native&&!proposal.batch?'第 '+(proposal.index+1)+' 页 · '+sections[proposal.index]:proposal.reason}</h2>
          {autoApplySwitch}
          <button disabled={busy} onClick={()=>{reset(x=>x+1);preview(undefined)}}>取消</button>
          <Button size="sm" variant="primary" disabled={busy} className="draft-primary" onClick={()=>accept(proposal)}>接受修改</Button>
        </div>
        {proposal.detail&&<p className="draft-detail">{proposal.detail}</p>}
        {proposal.native&&after&&<>
          <div className="draft-tabs draft-compare">
            <button aria-pressed={compare==='prior'} onClick={()=>setCompare('prior')}>原稿</button>
            <button aria-pressed={compare==='next'} onClick={()=>setCompare('next')}>候选稿</button>
            <button aria-pressed={compare==='both'} onClick={()=>setCompare('both')}>并排对照</button>
          </div>
          {!proposal.batch&&(before.title!==after.title || before.seconds!==after.seconds)&&<div className="draft-changes">
            {before.title!==after.title&&<div className="draft-change"><span>标题</span><del>{before.title}</del><Icon name="right" size={14}/><strong>{after.title}</strong></div>}
            {before.seconds!==after.seconds&&<div className="draft-change"><span>时长</span><del>{stamp(before.seconds*1000)}</del><Icon name="right" size={14}/><strong>{stamp(after.seconds*1000)}</strong></div>}
          </div>}
        </>}
        <div className="draft-pair" data-compare={proposal.native?compare:undefined}>
          {[draft,proposal.deck].map((d,i)=><section key={i}>
            {(!proposal.native||compare==='both')&&<h3>{i?'候选稿':'原稿'}{draft.pages.length!==proposal.deck.pages.length?' · '+d.pages.length+' 页':''}</h3>}
            {(proposal.batch??(i?Array.from({length:proposal.count},(_,offset)=>proposal.index+offset):[beforeIndex])).map(n=>{
              const s=d.pages[n]
              if(!s)return null
              return <div key={s.id}>{proposal.batch&&<strong>第 {n+1} 页 · {s.title}</strong>}<Preview deck={d} index={n}/>
                {layout(d,n).errors.filter(e=>!redundantNotice(e)).map(e=><p key={e} role="alert">{e}</p>)}
                {s.notes&&<><h4>讲稿{(!proposal.native||compare==='both')&&<small><Icon name="clock" size={13}/>{stamp(s.seconds*1000)}</small>}</h4><p>{s.notes}</p></>}
              </div>
            })}
          </section>)}
        </div>
      </div>:
    <fieldset className="draft-grid" disabled={busy}>
      <nav className="draft-nav" aria-label="页面大纲">
        <div className="draft-row"><strong>大纲 · {draft.pages.length} 页</strong>
          <button aria-label="加页" disabled={draft.pages.length>=maxPages} onClick={()=>insert(false)}><Icon name="add"/></button>
        </div>
        <PageOutline outline={outline} deck={draft} results={results} sections={sections}
          active={page.id} onSelect={go} report={report} projectId={p.id}/>
        <small><Icon name="clock" size={14}/>预计 {duration(total)}</small>
      </nav>

      <div className="draft-main">
        <div className="draft-tools">
          <div className="draft-actions">
            {binding.button}
            <Tool label="重新排版" icon="reflow" onClick={formatAll}/>
            <label className="draft-theme" title="主题">
              <i data-theme={draft.theme} aria-hidden="true"/>
              <span>{themes[draft.theme]}</span><Icon name="down" size={13}/>
              <select aria-label="主题" value={draft.theme} onChange={e=>edit({theme:e.target.value as Deck['theme']})}>
                {Object.entries(themes).map(([k,v])=><option value={k} key={k}>{v}</option>)}
              </select>
            </label>
          </div>
          <div className="draft-turn">
            <Tool label="上一张" icon="left" disabled={!idx} onClick={()=>go(draft.pages[idx-1].id)}/>
            <label className="draft-jump" title="跳转到幻灯片">
              <b>{idx+1}</b> / {draft.pages.length}<Icon name="down" size={12}/>
              <select aria-label="选择幻灯片" value={page.id} onChange={e=>go(e.target.value)}>
                {draft.pages.map((s,i)=><option key={s.id} value={s.id}>{i+1}　{sections[i]} {s.title||'未命名页'}</option>)}
              </select>
            </label>
            <Tool label="下一张" icon="right" disabled={idx===draft.pages.length-1} onClick={()=>go(draft.pages[idx+1].id)}/>
          </div>
          <div className="draft-actions">
            <Tool label="撤销" icon="undo" disabled={!undo.length} onClick={()=>history(true)}/>
            <Tool label="重做" icon="redo" disabled={!redo.length} onClick={()=>history(false)}/>
            {session&&<button className="draft-add" aria-label="加页" onClick={()=>{insert(false);expand(true)}} disabled={draft.pages.length>=maxPages}>
              <Icon name="add"/>
            </button>}
          </div>
        </div>
        <div className="draft-paper" tabIndex={session?0:undefined}
          role={session?'region':undefined} aria-label={session?'幻灯片预览':undefined}
          aria-keyshortcuts={session?'ArrowLeft ArrowUp ArrowRight ArrowDown':undefined}>
          <Preview playable deck={draft} index={idx} sheet={audit}/>
        </div>
        <div className="draft-pagebar">
          {session?<button className="draft-expand" aria-label={expanded?'收起编辑':'编辑与版本'} title={expanded?'收起编辑':'编辑、试讲反馈与版本'}
            aria-expanded={expanded} onClick={()=>expand(!expanded)}><Icon name="edit"/><Icon name="down" size={13}/></button>:
            <span className="draft-layout"><Icon name="slide"/>{page.layout==='course'&&page.course?courseKinds[page.course.kind]:layouts[page.layout]}</span>}
          <div className="draft-actions" role="group" aria-label="页面操作">
            <Tool label="上移" icon="up" disabled={idx===0} onClick={()=>move(-1)}/>
            <Tool label="下移" icon="lower" disabled={idx===draft.pages.length-1} onClick={()=>move(1)}/>
            <Tool label="复制" icon="copy" disabled={draft.pages.length>=maxPages} onClick={()=>insert(true)}/>
            <Tool label="删除页" icon="trash" disabled={draft.pages.length===1} onClick={()=>{
              edit(changePage(draft,page,[]));go(draft.pages[idx+1]?.id??draft.pages[idx-1].id)
            }}/>
          </div>
        </div>
        {(!session||!expanded)&&notesField}
        {shownErrors.length>0&&<p role="alert">{shownErrors.join(' · ')}</p>}
        {audit.warnings.length>0&&<small className="draft-warning">{audit.warnings.join(' · ')}</small>}
        {invalid.length>shownErrors.length&&<details><summary>其他页面 · {invalid.length-shownErrors.length} 处待调整</summary>
          {invalid.filter(s=>!s.startsWith('第 '+(idx+1)+' 页 · ')).map(s=><p key={s}>{s}</p>)}</details>}
      </div>
      <div ref={fields} className="draft-side">
        <div className="draft-tabs">
          <button aria-pressed={tab==='edit'} onClick={()=>setTab('edit')}>编辑</button>
          <button aria-pressed={tab==='review'} onClick={()=>setTab('review')}>试讲反馈{speech.length?' · '+speech.length:''}</button>
          <button aria-pressed={tab==='versions'} onClick={()=>setTab('versions')}>版本</button>
        </div>
        {tab==='edit'?<>
          <div className="draft-fields">
            <div className="layout-options" role="group" aria-label="版式">
              {Object.entries(layouts).map(([k,v])=><button key={k} aria-label={v} aria-pressed={k===page.layout}
                onClick={()=>update(k==='course'&&!page.course?{layout:'course',course:{kind:classify(lines(page)),images:[]}}:{layout:k as Layout})}>
                {k==='course'?'更多':<svg viewBox="0 0 72 40" width="72" aria-hidden="true">
                  {k==='cover'?<><rect x="13" y="15" width="46" height="4"/><rect x="23" y="24" width="26" height="2"/></>:
                  <><rect x="7" y="6" width="32" height="3"/>
                  {k==='compare'?<><rect x="7" y="14" width="27" height="20" opacity=".42"/><rect x="38" y="14" width="27" height="20" opacity=".42"/></>:
                  <>{k==='figure'&&<path d="M7 14h28v20H7zM8 31l8-8 5 5 5-6 8 9" fillRule="evenodd" opacity=".5"/>}
                  {[14,22,30].map(y=><rect key={y} x={k==='figure'?40:7} y={y} width={k==='figure'?25:58} height="3" opacity=".55"/>)}</>}
                  </>}
                </svg>}
              </button>)}
            </div>
            <label>时长（秒）<input aria-label="预计秒数" type="number" min="1" max="3600" value={page.seconds||''}
              onChange={e=>update({seconds:Number(e.currentTarget.value)})}/></label>
            <label>编号方式<select aria-label="编号方式" value={page.section!==undefined?'manual':page.chapter?'chapter':page.group?'group':'auto'} onChange={e=>{
              const mode=e.currentTarget.value
              const prior=draft.pages[idx-1]
              update({chapter:mode==='chapter'?true:undefined,group:mode==='group'&&prior&&!prior.section?prior.group||prior.id:undefined,
                section:mode==='manual'?sections[idx]:mode==='group'&&prior?.section?prior.section:undefined})
            }}>
              <option value="auto">自动递增</option>
              <option value="chapter" disabled={idx===0}>开启新章</option>
              <option value="group" disabled={idx===0}>沿用上一节</option>
              <option value="manual">指定节号</option>
            </select></label>
            <label>节号<input aria-label="标题节号" readOnly={page.section===undefined} value={page.section??sections[idx]}
              maxLength={7} placeholder="2.3" onChange={e=>update({section:e.target.value})}/></label>
          </div>
          <label className="draft-footer-choice">内容版式
            <select aria-label="内容版式" value={page.layout==='course'?page.course?.kind??'text':''} onChange={event=>chooseKind(event.target.value as keyof typeof courseKinds)}>
              <option disabled value="">科研与课程版式</option>
              {Object.entries(courseKinds).map(([kind,label])=><option key={kind} value={kind}>{label}</option>)}
            </select>
          </label>
          <label>标题<input aria-label="页面标题" maxLength={160} value={page.title} placeholder="这页要讲清什么？"
            onChange={e=>update({title:e.target.value})} onBlur={e=>{const h=heading(e.target.value);if(h.section)update({...h,chapter:undefined,group:undefined})}}/></label>
          {(page.layout==='figure'||page.layout==='course'&&['poster','plate'].includes(page.course?.kind??''))&&<div className="draft-row">
            <InputFile label={page.picture?'更换图片':'添加图片'} accept="image/png,image/jpeg,image/svg+xml" onPick={files=>void run(async()=>update({picture:await picture(files[0])}))}/>
            {page.picture&&<button onClick={()=>update({picture:undefined,imageRef:undefined})}>移除图片</button>}
          </div>}
          {page.layout==='course'&&page.course?.kind.startsWith('figure-')&&<div>
            <div className="draft-row">科研配图 · {figures.length}
              <InputFile label="添加科研图片" multiple accept="image/png,image/jpeg,image/svg+xml" onPick={files=>void run(()=>addFigures(files))}/>
              {page.picture&&!figures.length&&<button onClick={()=>update({picture:undefined})}>移除原图</button>}
            </div>
            {figures.map((image,index)=>{
              const modify=(diff:Partial<Reference>)=>setFigures(figures.map((item,at)=>at===index?{...item,...diff}:item))
              const zoom=image.zoom??(page.course?.kind==='figure-focus'?200:100)
              return <div key={index} className="draft-figure">
                <div className="draft-row">
                  {draft.assets?.[image.ref]&&<img src={draft.assets[image.ref].data} alt={'图 '+(index+1)}/>}
                  <InputFile label={'替换图 '+(index+1)} accept="image/png,image/jpeg,image/svg+xml" onPick={files=>void run(()=>addFigures(files,index))}/>
                  {index>0&&<button onClick={()=>{const next=figures.slice();next.splice(index,1);next.splice(index-1,0,image);setFigures(next)}}>前移</button>}
                  <button onClick={()=>modify({x:50,y:50,scale:100,zoom:undefined,zoomY:undefined})}>重置</button>
                  <button onClick={()=>setFigures(figures.filter((_,at)=>at!==index))}>移除</button>
                </div>
                <input aria-label={'图注 '+(index+1)} placeholder={'图 '+(index+1)+' · 图注'} maxLength={200} value={image.caption??''} onChange={event=>modify({caption:event.target.value})}/>
                <input aria-label={'图片来源 '+(index+1)} placeholder="来源 · 作者、年份、图号" maxLength={200} value={image.source??''} onChange={event=>modify({source:event.target.value})}/>
                {(['zoom','zoomY','scale','x','y'] as const).map(key=>{
                  const value=key==='zoom'?zoom:key==='zoomY'?image.zoomY??zoom:image[key]??(key==='scale'?100:50)
                  const label={zoom:'裁剪放大',zoomY:'纵向裁剪',scale:'尺寸',x:'水平位置',y:'垂直位置'}[key]
                  return <label key={key}>{label} {value}%<input type="range" aria-label={label+' '+(index+1)} min={key.startsWith('zoom')?100:key==='scale'?20:0} max={key.startsWith('zoom')?500:100} value={value} onChange={event=>modify({[key]:Number(event.target.value),...(key==='zoom'&&{zoomY:undefined})})}/></label>
                })}
              </div>
            })}
          </div>}
          <div className="draft-body-field">
            <div className="draft-row">
              <label htmlFor={bodyId}>{page.layout==='cover'?'副标题':'正文'}</label>
              {page.layout!=='compare'&&!(page.layout==='course'&&['table','chart','poster','agenda','divider','summary','closing'].includes(page.course?.kind??''))&&
                <label className="draft-spacing">段距<select aria-label="段距" value={page.paragraphGap??''}
                  onChange={event=>update({paragraphGap:event.target.value===''?undefined:Number(event.target.value)})}>
                  <option value="">自动</option>
                  {paragraphGaps.map(gap=><option key={gap} value={gap}>{gap} 磅</option>)}
                </select></label>}
            </div>
            <textarea id={bodyId} aria-label={page.layout==='cover'?'副标题':'正文'} rows={5} maxLength={8000} value={page.body}
              placeholder={page.layout==='course'?'### 小标题，**结论** 单独成行':page.layout==='compare'?'分两行写，例如\n观察：记录到了什么\n推断：证据支持什么':'每行一条，自动编号'}
              onChange={e=>update({body:e.target.value})}/>
          </div>
          {(page.layout!=='course'||Object.hasOwn(paperKinds,page.course?.kind??'')||['columns','flow','code','plate','text','cycle','branch','context'].includes(page.course?.kind??''))&&<div className="draft-row draft-style">
            <select aria-label="正文字体" value={page.font??''} onChange={e=>update({font:e.target.value||undefined})}>
              <option value="">默认字体</option>{pageFonts.map(font=><option key={font}>{font}</option>)}
            </select>
            {page.layout!=='cover'&&page.layout!=='compare'&&page.course?.kind!=='context'&&<select aria-label="正文字号" value={page.textSize??''} onChange={e=>update({textSize:Number(e.target.value)||undefined})}>
              <option value="">自动字号</option>{Array.from({length:19},(_,i)=><option key={i} value={14+i}>{14+i} 磅</option>)}
            </select>}
            <input type="color" aria-label="正文颜色" value={'#'+(page.textColor??'263C40')} onChange={e=>update({textColor:e.target.value.slice(1)})}/>
            {page.textColor&&<button onClick={()=>update({textColor:undefined})}>还原颜色</button>}
          </div>}
          <div className="draft-row draft-style">
            <select aria-label="PPT 动画" value={page.effect??''} onChange={e=>update({effect:e.target.value as Page['effect']||undefined})}>
              <option value="">无动画</option><option value="fade">淡入转场</option><option value="appear">末行点击出现</option>
            </select>
            <input placeholder="标题链接 https://" aria-label="标题链接" value={page.link??''} onChange={e=>update({link:e.target.value||undefined})}/>
          </div>
          {page.imageRef && !page.picture&&<small>原稿配图 {page.imageRef.split('/').pop()}。请用图文版式补图。</small>}
          {page.layout==='compare'&&page.body.trim()&&!page.body.includes('：')&&<small>用「标签：内容」设置栏标题。</small>}
          {session&&expanded&&notesField}
          <div className="draft-row">音视频
            <InputFile label="插入音视频" accept=".mp4,.mp3" onPick={files=>void run(async()=>{
              const pic=await readClip(files[0])
              const clip='assets/'+await assetId(pic)+(pic.data.startsWith('data:video/')?'.mp4':'.mp3')
              if(current.current.draft!==draft)throw Error('项目已变化，请重新选择')
              const next=prune({...changePage(draft,page,[{...page,clip}]),assets:{...draft.assets,[clip]:pic}})
              if(Object.values(next.assets??{}).reduce((total,item)=>total+item.data.length,0)>35e6)throw Error('素材合计过大')
              edit(next)
            },'读取音视频')}/>
            {page.clip&&<button onClick={()=>update({clip:undefined})}>移除 {page.clip.slice(-3).toUpperCase()}</button>}
          </div>
          <label>来源<input maxLength={500} placeholder="图号、文献或 DOI" value={page.source} onChange={e=>update({source:e.target.value})}/></label>
          <button aria-label="拆成两页并预览" disabled={lines(page).length<2 || draft.pages.length>=maxPages || page.layout==='figure'||page.layout==='course'}
            onClick={()=>propose(splitPage(page),'拆分预览','讲稿保留在第一页。')}>预览拆页</button>
        </>:tab==='review'?<>
          {original&&<small>试讲版本 · {new Date(original.date).toLocaleString()}</small>}
          {!speech.length&&<p>{report?.studio?.project===p.id?'本页暂无发言。':'录音结束后显示反馈。'}</p>}
          {speech.map(l=><div className="draft-feedback" key={l.id}>
            <small>{stamp(l.begin)}{l.page!==idx+1&&' · 原第 '+l.page+' 页'}</small>
            <p>{l.text}</p>
            {l.question&&<strong>{l.question}</strong>}
            {l.checks?.filter(c=>c.status!=='supports').map(c=>
              <p key={c.index}>待核查 · {c.reason}</p>)}
            <button disabled={page.notes.length+l.text.length+1>16000} onClick={()=>propose([{...page,notes:[page.notes,l.text].filter(Boolean).join('\n')}],'补入讲稿')}>补入讲稿</button>
          </div>)}
          {checks.map((c,i)=><div className="draft-feedback" key={i}>
            <strong>引文支持</strong><p>{c.text}</p><small>{c.evidence}</small>
            <button onClick={()=>propose([{...page,body:c.text,layout:'points'}],'替换正文',c.evidence)}>预览替换正文</button>
          </div>)}
        </>:<>
          <button onClick={()=>change(checkpoint(p,'手动保存'),false)}>存为版本</button>
          {!p.versions.length&&<small>暂无历史版本</small>}
          {p.versions.map((v,i)=>{
            const n=Math.max(0,v.deck.pages.findIndex(s=>s.id===page.id))
            return <div className="draft-feedback" key={v.id}>
              <strong>V{p.versions.length-i} · {v.reason}</strong>
              <small>{new Date(v.date).toLocaleString()} · {v.deck.pages.length} 页</small>
              {v.renderer&&<small>渲染器 {v.renderer.version} · {v.renderer.build} · 主题 v{v.renderer.themeVersion}</small>}
              <small>{changes(v.deck,draft).join('；')||'与当前稿一致'}</small>
              <button onClick={()=>preview({deck:v.deck,reason:'恢复版本 V'+(p.versions.length-i),index:n,count:1,
                detail:'恢复整份草稿，当前版本会保留。'+(v.deck.pages[n].id!==page.id?'此版本没有当前页，以首页对照。':'')})}>对比并恢复</button>
            </div>
          })}
        </>}
      </div>
    </fieldset>}
  </div>
}
