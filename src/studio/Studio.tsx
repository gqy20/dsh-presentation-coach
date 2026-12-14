import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { LinkedSource } from './LinkedSource'
import { chooseSource,readSource,type Source } from './source'
import { Hints } from '../workspace/Home'
import { Progress, useSessionWork } from '../workspace/progress'
import { FileMenu,Icon,Tool } from './Tools'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useConversation,textOf,type Session } from './Conversation'
import { read, remove, save, stamp, type Report } from '../workspace/storage'
import { packPending, pendingKey, sameDeck, unpackPending } from '../workspace/formats'
import { createProject, projects, getProject, Conflict } from './library'
import {
  type Page, type Deck, type Project, type Binding, type Layout,
  themes,layouts,blank,empty,bind,duration,splitPage,lines,noteSeconds,feedback,suggestions,diffDecks,mergeDecks,
  checkedPage,heading,sectionPattern,continuation,checkpoint,changePage,markdown,maxPages,uid
} from './model'
import { layout, draftPlanner } from './layout'
import { PageOutline } from './PageOutline'
import { Preview } from './Preview'
import { newDraft, readProject, download, makeDeck, picture, DraftQueue } from './actions'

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
type Proposal={deck:Deck;index:number;count:number;reason:string;detail?:string;native?:boolean}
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
  const [connection,connect]=useState<{id:string;source:Source}>()
  const [selected,setSelected]=useState<Project>()
  const [busy,setBusy]=useState(true)
  const [operation,describe]=useState('读取本机项目')
  useSessionWork(props.session,'studio',busy?operation:'')
  const [error,setError]=useState('')
  const initialized=useRef(false)
  async function run(fn:()=>Promise<void>,name='读取本机项目'){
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
  async function create(d:Deck,source?:Source){
    const p=await createProject(d)
    connect(source?{id:p.id,source}:undefined)
    setSelected(p); setList(await projects())
  }
  const picker=<div className="draft-picker">
    {list.length>0&&<label>本机项目<select aria-label="切换项目" value={selected?.id??''} onChange={e=>{
      const id=e.currentTarget.value
      void run(async()=>{const item=await getProject(id);connect(undefined);setSelected(item)})
    }}>
      {!selected && <option value="" disabled>本机项目</option>}
      {list.map(it=><option key={it.id} value={it.id}>{it.id===selected?.id ? selected.draft.name : it.name}</option>)}
    </select></label>}
    <div className="draft-entry-actions">
    <button className="draft-new" onClick={()=>void run(()=>create(empty()))}><Icon name="add"/>新建项目</button>
    <InputFile label="导入" accept=".md,.json" multiple onPick={files=>void run(async()=>create(await readProject(files)),'导入汇报')}/>
    <InputFile label="导入课程目录" accept="" directory multiple onPick={files=>void run(async()=>create(await readProject(files)),'读取课程与配图')}/>
    </div>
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
  return <div className="draft-studio" onDragOver={event=>event.preventDefault()} onDrop={drop}>
    <Hints/>
    <Progress text={busy?operation:''}/>
    {error&&<div role="alert">{error}</div>}
    {selected?<Editor key={selected.id} source={connection?.id===selected.id?connection.source:undefined} detach={()=>connect(undefined)} {...props} p={selected} busy={busy} run={run} picker={picker}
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
    </div>}
  </div>
}
type EditorProps=Props & {
  p:Project; busy:boolean; picker:React.ReactNode; source?:Source;detach:()=>void
  onSaved:(p:Project)=>void; run:(fn:()=>Promise<void>,name?:string)=>Promise<void>
}
function Editor({source,detach,session,autoApply,onAutoApplyChange,feedbackEnabled,onFeedbackChange,p:initial,initial:position,report,link,onClose,onRehearse,busy,picker,onSaved,run}:EditorProps){
  const [p,set]=useState(initial)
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
  const [notice,setNotice]=useState('')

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
  const [reflow,setReflow]=useState('')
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
    const all=planner(draft,idx,true)
    refresh(n=>n+1)
    setReflow(all.errors.length?'全稿检查 · '+all.errors.length+' 处待调整':'已重排 '+draft.pages.length+' 页')
  }
  useEffect(()=>{
    if(!reflow)return
    const timer=setTimeout(()=>setReflow(''),3200)
    return ()=>clearTimeout(timer)
  },[reflow])
  useSessionWork(session,'candidate',proposal?'第 '+(proposal.index+1)+' 页 · 改稿待确认':'','attention')
  const pendingSave=saveStatus!=='已保存'
  const revision=useMemo(()=>uid(),[draft,generation])
  const selectedIndex=proposal?.native?proposal.index:idx
  const active=draft.pages[selectedIndex]
  const binding=useConversation(session,{
    project:p.id,revision,pageId:active.id,index:selectedIndex,total:draft.pages.length,section:sections[selectedIndex],
    name:draft.name,page:textOf(active),hasPicture:!!active.picture,source:active.source,autoApply,feedback:feedbackEnabled,
    candidate:proposal?.native?proposal.deck.pages.slice(proposal.index,proposal.index+proposal.count).map(textOf):undefined,
    remarks:tab==='review'?feedback(report,p.id,active.id).slice(-6).map(l=>[l.text,l.question,...suggestions([l]).map(c=>c.text)].filter(Boolean).join(' · ')).join('\n'):undefined
  },busy||pendingSave||!!(proposal&&!proposal.native)||!sectionPattern.test(sections[selectedIndex]),answer=>{
    if(answer.project!==p.id || answer.revision!==revision || current.current.draft!==draft)return
    const original=draft.pages[answer.index]
    if(!original || original.id!==answer.pageId)return
    try{
      const pages=answer.pages.map((next,i)=>{
        const base=i?{...continuation(original),source:original.source}:original
        return {...checkedPage(next,base),seconds:next.seconds}
      })
      const result={deck:changePage(draft,original,pages),index:answer.index,count:pages.length,
        reason:answer.reason,native:true}
      if(autoApply&&answer.autoApply===autoApply){
        accept(result,true)
        setNotice('第 '+(answer.index+1)+' 页已自动应用，可撤销。')
      }else{
        setCompare('next')
        preview(result)
      }
    }catch(e){fail(message(e))}
  })
  async function flush(value:Project){
    clearTimeout(timeout.current)
    timeout.current=undefined
    status('保存中…')
    try{
      await queue.save(value)
      await remove(pendingKey(value.id)).catch(()=>{})
      persisted.current=value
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
    setReflow('');current.current=next;set(next);status('保存中…')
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
      setNotice('本地修改已另存为新项目「'+copy.draft.name+'」，可从项目菜单打开。')
      return
    }
    const deck=kind==='saved'?saved.draft:mergeDecks(local.draft,saved.draft,choices,conflict.base)
    const merged={...saved,draft:deck}
    queue.reset(saved.revision)
    resolveConflict(undefined)
    current.current=merged;persisted.current=merged
    set(merged);setReflow('')
    if(!deck.pages.some(s=>s.id===id))select(deck.pages[0].id)
    await flush(merged)
  }
  function edit(diff:Partial<Deck>){change({...p,draft:{...draft,...diff}})}
  function update(diff:Partial<Page>){
    edit(changePage(draft,page,[newDraft(page,diff)]))
  }
  function go(target:string){select(target)}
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
    const before=checkpoint(p,'修改前')
    const after=checkpoint({...before,draft:result.deck},automatic?'自动应用 · '+result.reason:result.reason)
    change(after)
    preview(undefined)
    if(!automatic){
      go(result.deck.pages[result.index].id)
      setTab('edit')
    }
  }
  const exported=useRef<{draft:Deck;file:File}|undefined>(undefined)
  async function output(play:boolean){
    if(!draft.name.trim())throw Error('请填写项目名')
    if(play && audit.errors.length)throw Error('第 '+(idx+1)+' 页 · '+audit.errors[0])
    if(!play){
      const full=planner(draft,idx,true)
      refresh(n=>n+1)
      if(full.errors.length)throw Error(full.errors[0])
      if(exported.current?.draft!==draft)exported.current={draft,file:await makeDeck(draft,full.results.map(r=>r.sheet!))}
    }
    const next=checkpoint(p,play?'进入试讲':'导出 PPTX')
    if(next!==p || pendingSave){
      current.current=next;set(next)
      await flush(next)
    }
    if(play)return onRehearse(next.draft,bind(next))
    // A repeat download may reuse only this exact immutable revision.
    if(exported.current?.draft!==draft)throw Error('课件已变化，请重新导出')
    download(draft,exported.current.file,'.pptx')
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
    title="自动应用 · 仅限本会话发送时绑定的页面改稿">
    <input type="checkbox" role="switch" checked={!!autoApply} aria-label="自动应用"
      aria-description="默认开启。仅本会话发送时绑定的页面改稿可自动应用，保留改前版本并可撤销"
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
          <button onClick={()=>{change(checkpoint(p,'手动保存'),false);setTab('versions');expand(true)}}>存为版本</button>
          <button aria-label="导出项目" onClick={()=>download(draft,JSON.stringify(draft),'.json')}>导出项目 <small>JSON · 含配图</small></button>
          <button aria-label="导出 Markdown" onClick={()=>download(draft,markdown(draft),'.md')}>导出 Markdown <small>仅文字</small></button>
        </div>
      </FileMenu>
      <input className="draft-name" aria-label="项目名" title={draft.name+' · 点击重命名'} disabled={busy}
        placeholder="项目名" maxLength={120} value={draft.name} onChange={e=>edit({name:e.target.value})}/>
      <span className="draft-state" role="status" aria-label={saveStatus} title={saveStatus}>
        {!busy&&(saveStatus==='保存中…'?<i className="draft-saving" aria-hidden="true"/>:
          saveStatus==='未保存'?<Icon name="warning"/>:<Icon name="tick" size={14}/>)}
      </span>
      <div className="draft-actions">
        {autoApplySwitch}
        {feedbackSwitch}
        <Button size="sm" className="draft-export" aria-label="导出 PPTX" data-tip="导出 PPTX" icon={<Icon name="export"/>}
          disabled={busy} onClick={()=>void run(()=>output(false),'生成 PPTX')}/>
        <Button size="sm" className="draft-primary" aria-label="进入试讲" variant="primary" disabled={busy}
          icon={<Icon name="play"/>} onClick={()=>void run(()=>output(true),'准备试讲')}>试讲</Button>
      </div>
    </header>}
    {source&&<LinkedSource source={source} draft={draft} blocked={busy||!!proposal||pendingSave||current.current!==p}
      detach={detach} apply={(next,manual)=>{
        const prior=manual?checkpoint(current.current,'外部更新前'):current.current
        change({...prior,draft:next})
        if(!next.pages.some(s=>s.id===page.id))go(next.pages[Math.min(idx,next.pages.length-1)].id)
      }}/>}
    {reflow&&<small className="layout-result" role="status">{reflow}</small>}
    {notice&&<div className="layout-result" role="status">{notice} <button onClick={()=>setNotice('')}>知道了</button></div>}
    {saveError&&<div role="alert">{saveError} <button onClick={()=>void run(()=>flush(p))}>重试保存</button></div>}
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
        <div className="draft-row draft-decision"><h2>{proposal.native?'第 '+(proposal.index+1)+' 页 · '+sections[proposal.index]:proposal.reason}</h2>
          {autoApplySwitch}
          <button onClick={()=>{reset(x=>x+1);preview(undefined)}}>取消</button>
          <Button size="sm" variant="primary" className="draft-primary" onClick={()=>accept(proposal)}>接受修改</Button>
        </div>
        {proposal.detail&&<p className="draft-detail">{proposal.detail}</p>}
        {proposal.native&&after&&<>
          <div className="draft-tabs draft-compare">
            <button aria-pressed={compare==='prior'} onClick={()=>setCompare('prior')}>原稿</button>
            <button aria-pressed={compare==='next'} onClick={()=>setCompare('next')}>候选稿</button>
            <button aria-pressed={compare==='both'} onClick={()=>setCompare('both')}>并排对照</button>
          </div>
          {(before.title!==after.title || before.seconds!==after.seconds)&&<div className="draft-changes">
            {before.title!==after.title&&<div className="draft-change"><span>标题</span><del>{before.title}</del><Icon name="right" size={14}/><strong>{after.title}</strong></div>}
            {before.seconds!==after.seconds&&<div className="draft-change"><span>时长</span><del>{stamp(before.seconds*1000)}</del><Icon name="right" size={14}/><strong>{stamp(after.seconds*1000)}</strong></div>}
          </div>}
        </>}
        <div className="draft-pair" data-compare={proposal.native?compare:undefined}>
          {[draft,proposal.deck].map((d,i)=><section key={i}>
            {(!proposal.native||compare==='both')&&<h3>{i?'候选稿':'原稿'}{draft.pages.length!==proposal.deck.pages.length?' · '+d.pages.length+' 页':''}</h3>}
            {(i?d.pages.slice(proposal.index,proposal.index+proposal.count):[draft.pages[beforeIndex]]).map((s,k)=>{
              const n=i?proposal.index+k:beforeIndex
              return <div key={s.id}><Preview deck={d} index={n}/>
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
          <Preview deck={draft} index={idx} sheet={audit}/>
        </div>
        <div className="draft-pagebar">
          {session?<button className="draft-expand" aria-label={expanded?'收起编辑':'编辑与版本'} title={expanded?'收起编辑':'编辑、试讲反馈与版本'}
            aria-expanded={expanded} onClick={()=>expand(!expanded)}><Icon name="edit"/><Icon name="down" size={13}/></button>:
            <span className="draft-layout"><Icon name="slide"/>{layouts[page.layout]}</span>}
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
                onClick={()=>update({layout:k as Layout})}>
                <svg viewBox="0 0 72 40" width="72" aria-hidden="true">
                  {k==='cover'?<><rect x="13" y="15" width="46" height="4"/><rect x="23" y="24" width="26" height="2"/></>:
                  <><rect x="7" y="6" width="32" height="3"/>
                  {k==='compare'?<><rect x="7" y="14" width="27" height="20" opacity=".42"/><rect x="38" y="14" width="27" height="20" opacity=".42"/></>:
                  <>{k==='figure'&&<path d="M7 14h28v20H7zM8 31l8-8 5 5 5-6 8 9" fillRule="evenodd" opacity=".5"/>}
                  {[14,22,30].map(y=><rect key={y} x={k==='figure'?40:7} y={y} width={k==='figure'?25:58} height="3" opacity=".55"/>)}</>}
                  </>}
                </svg>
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
          <label>标题<input aria-label="页面标题" maxLength={160} value={page.title} placeholder="这页要讲清什么？"
            onChange={e=>update({title:e.target.value})} onBlur={e=>{const h=heading(e.target.value);if(h.section)update({...h,chapter:undefined,group:undefined})}}/></label>
          {page.layout==='figure'&&<div className="draft-row">
            <InputFile label={page.picture?'更换图片':'添加图片'} accept="image/png,image/jpeg" onPick={files=>void run(async()=>update({picture:await picture(files[0])}))}/>
            {page.picture&&<button onClick={()=>update({picture:undefined})}>移除图片</button>}
          </div>}
          <label>{page.layout==='cover'?'副标题':'正文'}
            <textarea aria-label={page.layout==='cover'?'副标题':'正文'} rows={5} maxLength={8000} value={page.body}
              placeholder={page.layout==='compare'?'分两行写，例如\n观察：记录到了什么\n推断：证据支持什么':'每行一条，自动编号'}
              onChange={e=>update({body:e.target.value})}/>
          </label>
          {page.imageRef && !page.picture&&<small>原稿配图 {page.imageRef.split('/').pop()}。请用图文版式补图。</small>}
          {page.layout==='compare'&&page.body.trim()&&!page.body.includes('：')&&<small>用「标签：内容」设置栏标题。</small>}
          {session&&expanded&&notesField}
          <label>来源<input maxLength={500} placeholder="图号、文献或 DOI" value={page.source} onChange={e=>update({source:e.target.value})}/></label>
          <button aria-label="拆成两页并预览" disabled={lines(page).length<2 || draft.pages.length>=maxPages || page.layout==='figure'}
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
              <button onClick={()=>preview({deck:v.deck,reason:'恢复版本 V'+(p.versions.length-i),index:n,count:1,
                detail:'恢复整份草稿，当前版本会保留。'+(v.deck.pages[n].id!==page.id?'此版本没有当前页，以首页对照。':'')})}>对比并恢复</button>
            </div>
          })}
        </>}
      </div>
    </fieldset>}
  </div>
}
