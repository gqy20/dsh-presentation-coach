import {visibleExamples,exampleDeck} from '../workspace/Examples'
import {ProjectBrowser} from '../workspace/ProjectBrowser'
import {DurationInput,NotesResize,OutlineResize,VersionHistory,clock} from './EditorControls'
import {ExportReview} from './ExportReview'
import {DeliveryCheck} from './DeliveryCheck'
import {ReadingEdition} from './ReadingEdition'
import {EditorTools,type EditorTool} from './EditorTools'
import {ConsistencyReview} from './ConsistencyReview'
import {SlideGallery,trialSummary} from './SlideGallery'
import {rehearsalAudit} from './rehearsal-audit'
import {shortcut,insertImages,batchPages} from './editor-ops'
import {manageProject,findBinding,markdownKey} from './managed'
import {portableDeck,authorize,pickJson,openDirectory,pickRoot,gitHead,type Directory} from './directory'
import {prepareFormulas,useFormulas} from './math-client'
import {changes,prune} from './project-files'
import {readClip} from './clips'
import {Splitter} from '../workspace/Splitter'
import {feedback,suggestions} from './rehearsal'
import {useProjectDraft,message} from './useProjectDraft'
import {useStudioAgent,type Proposal} from './useStudioAgent'
import {rememberProject,rememberedProject} from './link-state'
import {DesignChoices} from './DesignChoices'
import {useStudioExport} from './useStudioExport'
import {useFolderSync} from './useFolderSync'
import {useProjectCloud} from '../workspace/useProjectCloud'
import {MultiExport} from './MultiExport'
import {PivotFields} from './PivotFields'
import {systems,type SystemId} from './systems'
import {ChartFields} from './ChartFields'
import {AnimationPanel} from './AnimationPanel'
import type {PreviewPlayback} from './preview-animations'
import {startMetric,measured,measuredSync} from './performance'
import {CoachError} from '../issues'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { LinkedSource } from './LinkedSource'
import { chooseSource,readSource,type Source } from './source'
import { Hints } from '../workspace/Home'
import { Feedback, useSessionWork, type FeedbackProps } from '../workspace/progress'
import type { ProjectControls } from '../workspace/settings-panels'
import { ExportMenu,FileMenu,SettingsButton,Icon,Tool,ToolbarMenu } from './Tools'
import {compactDate} from '../workspace/display'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {Quotes,Session} from './Conversation'
import {read,save,remove,stamp,type Report} from '../workspace/storage'
import {Conflict,createProject,projects,getProject} from './library'
import {
  type Page, type Deck, type Project, type Binding, type Layout,
  themes,paragraphGaps,pageFonts,layouts,transitions,blank,bind,duration,splitPage,lines,noteSeconds,presentationSeconds,diffDecks,
  heading,continuation,checkpoint,taskCheckpoint,changePage,markdown,maxPages
} from './model'
import { layout, draftPlanner } from './layout'
import {trimFigure} from './figure-trim'
import {reconcile,repairs} from './reconcile'
import { PageOutline } from './PageOutline'
import {preserveSections} from './sections'
import {typography} from './geometry'
import { Preview,prefetchPreview } from './Preview'
import { downloadSource,newDraft, readProject, courseFolders, attachImages, download, picture } from './actions'
import {pageHeaders} from './design'
import {frontKinds} from './defense'
import { defenseKinds, courseKinds, paperKinds, type Reference } from './course'
import {assetId} from './assets'
import { ScopePicker, useProjectLink } from './Scope'
import { useStudioPanel } from './launch'
import {mathPages,hasMath} from './formula'
import {formatExcerpt} from './inline-edit'
import {localPreset,readPersonal,usePreset} from './templates'
import {TemplatePicker} from './TemplatePicker'
import {SelectionLayer} from './SelectionLayer'
import {CanvasFields,editCanvasLayer,type LayerChange} from './CanvasFields'
import {reviseDiagram} from './diagram-edit'
import type {Diagram} from './diagram-native'
import {canvasId,type CanvasItem} from './canvas'
import type {ElementPatch,Reference as ElementReference} from './elements'
import { applyBatch,checkDeck,creationReceipt } from './batch'

type Props={
  projectId?:string
  renameId?:string
  session?:Session
  autoApply?:string
  onAuto?:(auto:boolean)=>void
  settings:(project:ProjectControls,id?:string)=>React.ReactNode
  settingsOpen:boolean
  openSettings:(section?:'storage')=>void
  feedbackEnabled?:boolean
  onClose:()=>void
  onRehearse:(draft:Deck,link:Binding)=>Promise<void>
  report?:Report
  revisionLine?:string
  clearRevision?:()=>void
  link?:Binding
  current?:Deck
  initial:number
}
// These are already visible as field placeholders; keep them for export blocking,
// but do not repeat them under the preview.
function redundantNotice(text:string){return /(^| · )(标题缺失 · 填写标题|正文缺失 · 填写正文|项目名缺失 · 填写项目名)$/.test(text)}
function ReplaceImage({pick}:{pick:(file:File)=>void}){
  const input=useRef<HTMLInputElement>(null)
  return <>
    <input hidden ref={input} type="file" accept="image/png,image/gif,image/jpeg,image/svg+xml" aria-label="替换选中图片文件" onChange={event=>{
      const file=event.target.files?.[0]
      event.target.value=''
      if(file)pick(file)
    }}/>
    <button onClick={()=>input.current?.click()}>替换</button>
  </>
}
function FigureTools({pick,zoom,crop}:{pick:(file:File)=>void;zoom:number;crop:(zoom:number)=>void}){
  const [value,adjust]=useState<number>()
  return value===undefined?<><ReplaceImage pick={pick}/><button onClick={()=>adjust(zoom)}>裁剪</button></>:<>
    <input aria-label="裁剪放大比例" type="range" min={100} max={500} value={value} onChange={event=>adjust(event.target.valueAsNumber)}/>
    <output>{value}%</output>
    <button onClick={()=>{if(value!==zoom)crop(value);adjust(undefined)}}>应用</button>
    <button onClick={()=>adjust(undefined)}>取消</button>
  </>
}
function InputFile({label,accept,multiple,directory,onPick,caption}:{label:string;accept:string;multiple?:boolean;directory?:boolean;onPick:(files:File[])=>void;caption?:string}){
  const input=useRef<HTMLInputElement>(null)
  return <>
    <input ref={input} {...(directory?{webkitdirectory:''}:{})} hidden type="file" aria-label={label+'文件'} accept={accept} multiple={multiple} onChange={e=>{
      const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value=''
      if(files.length)onPick(files)
    }}/>
    <button type="button" className="draft-import" aria-label={caption??label}
      data-tip={caption?undefined:label==='导入'?'导入 Markdown / JSON 副本':label} onClick={()=>input.current?.click()}>
      <Icon size={19} name={label==='导入'?'upload':label==='导入课程目录'?'folderIn':'photo'}/>
      {caption}
    </button>
  </>
}

export function Studio(props:Props){
  const [list,setList]=useState<Awaited<ReturnType<typeof projects>>>([])
  const [folderLink,linkFolder]=useState<{id:string;directory:Directory}>()
  const [connection,connect]=useState<{id:string;source:Source}>()
  const [selected,setSelected]=useState<Project>()
  useEffect(()=>{
    if(!selected||connection?.id===selected.id)return
    let closed=false
    void read<Source>(markdownKey(selected.id)).then(source=>{
      if(source&&!closed)connect({id:selected.id,source})
    }).catch(()=>setError('未能恢复 Markdown 关联'))
    return ()=>{closed=true}
  },[selected?.id])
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
  const [error,setError]=useState('')
  const initialized=useRef(false)
  async function run(fn:()=>Promise<unknown>,name='读取本机项目',propagate=false){
    describe(name)
    setError('');setBusy(true)
    try{await fn()}catch(e){setError(message(e));if(propagate)throw e}finally{setBusy(false)}
  }
  useEffect(()=>{
    if(initialized.current)return
    initialized.current=true
    void run(async()=>{
      const entries=await projects()
      setList(entries)
      if(props.projectId==='new'){chooseTemplate(true);return}
      const id=props.projectId==='choose'?undefined:props.projectId??props.link?.project??(props.session?rememberedProject(props.session.sessionId):entries[0]?.id)
      if(id) setSelected(await getProject(id))
    })
  },[])
  useEffect(()=>{
    const reload=()=>{void projects().then(setList)}
    window.addEventListener('coach-projects-discovered',reload)
    return ()=>window.removeEventListener('coach-projects-discovered',reload)
  },[])
  useEffect(()=>{
    if(props.session&&selected)rememberProject(props.session.sessionId,selected.id)
  },[props.session,selected?.id])
  const [choosingTemplate,chooseTemplate]=useState(false)
  const [creation,stage]=useState<Deck>()
  const blocked=useRef(false)
  const [sharing,share]=useState<{names:string[];finish:(allow:boolean)=>void}>()
  useEffect(()=>()=>sharing?.finish(false),[sharing,props.session?.sessionId])
  async function create(d:Deck,source?:Source,generated=false,directory?:Directory){
    const p=await createProject(d,generated?'会话创建':undefined)
    if(source)await save(markdownKey(p.id),source).catch(()=>setError('本次关联有效，重开时需重新选择 Markdown'))
    if(!source&&!directory){
      try{directory=await manageProject(p)}
      catch(e){setError('已保存到本机，创建源稿失败 · '+message(e))}
    }
    linkFolder(directory?{id:p.id,directory}:undefined)
    connect(source?{id:p.id,source}:undefined)
    setSelected(p); setList(await projects())
    return p.id
  }
  useStudioPanel(!busy?props.session?.sessionId:undefined,async command=>{
    if(command.kind==='projects'||command.kind==='examples'){
      const entries=command.kind==='projects'?(await projects()).map(({id,name})=>({id,name})):
        (await visibleExamples()).map(({id,cover})=>({id,name:cover.name}))
      const matches=entries.filter(entry=>entry.name.toLowerCase().includes(command.query.toLowerCase()))
      const rows=matches.slice(0,20)
      const allow=await new Promise<boolean>(resolve=>{
        const timer=setTimeout(()=>finish(false),20000)
        function finish(ok:boolean){clearTimeout(timer);share(undefined);resolve(ok)}
        share({names:rows.map(row=>row.name),finish})
      })
      return JSON.stringify(allow?{entries:rows,truncated:matches.length>20}:{state:'declined'})
    }
    if(command.kind==='templates')return JSON.stringify({templates:readPersonal().map(({id,name})=>({id,name}))})
    if(command.kind==='open')return '已打开本会话的 PPT 制作。新建整稿可继续调用 create。'
    if(blocked.current||creation||courses)throw Error('当前有未保存修改或待确认候选，请先处理')
    if(command.kind==='openProject'||command.kind==='duplicate'){
      setBusy(true)
      try{
        const item=command.source==='projects'?(await projects()).find(row=>row.id===command.item):undefined
        const example=command.source==='examples'?(await visibleExamples()).find(row=>row.id===command.item):undefined
        if(!item&&!example)throw Error('项目或案例已不可用，请重新查询')
        const project=item?await getProject(item.id):undefined
        if(command.kind==='openProject'){
          if(!project||blocked.current)throw Error('无法切换项目，请检查当前编辑状态')
          linkFolder(undefined);connect(undefined);setSelected(project)
          return JSON.stringify({state:'opened',name:project.draft.name,next:'new_turn'})
        }
        const original=project?.draft??await exampleDeck(example!)
        const deck={...original,name:original.name+' · 副本'}
        if(blocked.current)throw Error('请先处理未保存修改')
        if(!props.autoApply){stage(deck);return creationReceipt(deck,'pending')}
        await create(deck,undefined,true)
        return JSON.stringify({state:'saved',name:deck.name,total:deck.pages.length,next:'new_turn'})
      }finally{setBusy(false)}
    }
    if(command.kind!=='create')throw Error('未知项目操作')
    const finish=startMetric('import')
    describe('正在创建汇报')
    setError('')
    setBusy(true)
    try{
      const sourceDeck=command.media?await attachImages(command.deck,ref=>{
        const bytes=command.media?.[ref]
        if(!bytes)return
        const type=/\.mp4$/i.test(ref)?'video/mp4':/\.mp3$/i.test(ref)?'audio/mpeg':/\.gif$/i.test(ref)?'image/gif':/\.png$/i.test(ref)?'image/png':/\.svg$/i.test(ref)?'image/svg+xml':'image/jpeg'
        return new File([Uint8Array.from(atob(bytes),char=>char.charCodeAt(0))],ref,{type})
      },true):command.deck
      const deck=command.localTemplate?usePreset(sourceDeck,localPreset(command.localTemplate)):sourceDeck
      await prepareFormulas(deck)
      checkDeck(deck)
      if(!props.autoApply){
        stage(deck)
        finish(true,{traceId:command.traceId,pages:deck.pages.length})
        return creationReceipt(deck,'pending')
      }
      const project=await create(deck,undefined,true)
      finish(true,{traceId:command.traceId,project,pages:deck.pages.length})
      return creationReceipt(deck,'saved')
    }catch(e){finish(false,{traceId:command.traceId});throw e}finally{setBusy(false)}
  })
  const [dragging,setDragging]=useState(false)
  const recent=list.length>0
  function openProject(id:string){
    void run(async()=>{const item=await getProject(id);linkFolder(undefined);connect(undefined);setSelected(item)})
  }
  async function openJson(dropped?:FileSystemFileHandle){
    try{
      const file=dropped??await pickJson()
      if(!await authorize(file,true))throw Error('未获得文件写入权限，可使用导入副本')
      const existing=await findBinding(file)
      if(existing){
        const item=await getProject(existing)
        linkFolder(undefined);connect(undefined);setSelected(item);return
      }
      const directory=await openDirectory(file)
      await create(directory.deck,undefined,false,directory)
    }catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))throw e}
  }
  const imports=<>
    <InputFile label="导入" caption={selected?undefined:'Markdown / JSON 副本'} accept=".md,.json" multiple onPick={files=>void run(()=>importFiles(files),'导入汇报')}/>
    <InputFile label="导入课程目录" caption={selected?undefined:'导入课程目录'} accept="" directory multiple onPick={files=>importCourse(files)}/>
  </>
  const settings=<SettingsButton disabled={busy} open={props.settingsOpen} onClick={()=>props.openSettings()}/>
  const [renameId,renameProject]=useState(props.renameId)
  const sourceActions=<>
    <button disabled={busy} onClick={()=>void run(()=>openJson(),'打开项目 JSON')}><Icon name="file"/>打开项目 JSON<small>双向同步</small></button>
    <button disabled={busy} onClick={()=>void run(async()=>{
      try{
        const root=await pickRoot()
        const recovered=await portableDeck(root)
        if(recovered){await create(recovered);return}
        const directory=await openDirectory(root)
        await create(directory.deck,undefined,false,directory)
      }catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))throw error}
    },'打开双向同步目录')}><Icon name="file"/>打开源稿目录<small>MD/JSON 同步</small></button>
    <button title="打开为独立项目，制作期间自动读取文件改动" onClick={()=>void run(async()=>{
      try{const source=await chooseSource();await create(source.deck,source)}
      catch(e){if(!(e instanceof DOMException && e.name==='AbortError'))throw e}
    },'关联 Markdown')}><Icon name="link"/>关联 Markdown<small>只读</small></button>
    {props.current&&!props.link&&<button title="只提取已识别的文字和备注，图片、样式与动画不会复制"
      onClick={()=>void run(()=>create(props.current!))}>从课件提取文字</button>}
  </>
  const [projectQuery,setProjectQuery]=useState('')
  const picker=<div className="draft-picker">
    <div className="draft-entry-actions">
      {selected&&recent&&<button className="draft-project-home" aria-label="返回项目列表" title="项目列表" onClick={()=>setSelected(undefined)}><Icon name="folderIn" size={17}/></button>}
      {!selected&&<h1>{recent?'我的汇报':'PPT 演讲搭子'}</h1>}
      <button className="draft-new" aria-label="新建项目" data-tip="新建项目" onClick={()=>chooseTemplate(true)}><Icon name="add" size={18}/>{!selected&&'新建汇报'}</button>
      {selected?imports:<ToolbarMenu importing="text" disabled={busy} label="导入" tip="导入为独立项目">{imports}</ToolbarMenu>}
      {!selected&&settings}
    </div>
    {selected&&recent&&<section className="draft-project-switch" aria-label="项目列表">
      <label className="draft-project-search">
        <input aria-label="搜索项目" placeholder="搜索项目" value={projectQuery} onChange={event=>setProjectQuery(event.currentTarget.value)}/>
      </label>
      <div className="draft-project-list" role="listbox" aria-label="项目列表">
        {list.filter(it=>!projectQuery.trim()||it.name.toLocaleLowerCase().includes(projectQuery.trim().toLocaleLowerCase())).map(it=>{
          const current=it.id===selected.id
          return <button key={it.id} role="option" aria-selected={current} className="draft-project-option" onClick={()=>{setProjectQuery('');void openProject(it.id)}}>
            <span><strong>{current?selected.draft.name:it.name}</strong><small title={'最近保存 · '+new Date(it.date).toLocaleString('zh-CN',{hour12:false})}>{current?selected.draft.pages.length+' 页 · ':''}{compactDate(it.date)}</small></span>
            {current&&<Icon name="check" size={16}/>}
          </button>
        })}
        {!list.some(it=>!projectQuery.trim()||it.name.toLocaleLowerCase().includes(projectQuery.trim().toLocaleLowerCase()))&&<p className="draft-project-empty">没有匹配的项目</p>}
      </div>
    </section>}
    {!selected&&<ProjectBrowser list={list} edit={(id,rename)=>{renameProject(rename?id:undefined);openProject(id)}} loading={busy}/>}
    {selected?sourceActions:<div className="project-more">
      <MultiExport list={list}/>{sourceActions}
    </div>}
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
      if(valid.length===1&&/\.json$/i.test(valid[0].name))return openJson(valid[0])
      const source=await readSource(valid)
      await create(source.deck,source)
    },'关联 Markdown')
  }
  const feedback={progress:busy?operation:'',error,dismiss:()=>setError('')}
  return <div className="draft-studio" onDragOver={event=>{
    event.preventDefault()
    if(!selected&&!creation&&!busy&&event.dataTransfer.types.includes('Files'))setDragging(true)
  }} onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setDragging(false)}}
    onDrop={event=>{setDragging(false);if(!creation)drop(event);else event.preventDefault()}}>
    <Hints/>
    {sharing&&<dialog className="draft-multi" aria-label="分享项目名称" ref={node=>{if(node&&!node.open)node.showModal()}}
      onCancel={()=>sharing.finish(false)} onKeyDown={e=>e.stopPropagation()}>
      <h2>允许当前对话查看以下名称？</h2>
      <p>本轮可打开项目或创建副本。正文和讲稿不会随列表发送。</p>
      <div className="draft-multi-list">{sharing.names.length?sharing.names.map((name,i)=><p key={i}>{name}</p>):'没有匹配结果'}</div>
      <div className="draft-row"><button autoFocus onClick={()=>sharing.finish(false)}>取消</button>
        <button onClick={()=>sharing.finish(true)}>仅本轮允许</button></div>
    </dialog>}
    {choosingTemplate&&<TemplatePicker close={()=>chooseTemplate(false)} apply={deck=>{chooseTemplate(false);void run(()=>create(deck))}}/>}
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
    {!creation&&(selected?<Editor list={list} key={selected.id} folder={folderLink?.id===selected.id?folderLink.directory:undefined} feedbackProps={feedback} blocked={blocked} source={connection?.id===selected.id?connection.source:undefined} detach={()=>{connect(undefined);void remove(markdownKey(selected.id)).catch(()=>setError('无法移除关联'))}} {...props} renameId={renameId} p={selected} busy={busy} run={run} back={()=>{if(!blocked.current)setSelected(undefined)}} picker={picker}
       onSaved={item=>{
         setSelected(item)
         void projects().then(setList).catch(()=>setError('无法更新项目列表'))
       }}/>:
    <div className="draft-welcome" data-empty={!recent}>
      {!props.session&&<button aria-label="返回演讲" onClick={props.onClose}>‹ 返回演讲</button>}
      {!busy&&<>
        {props.settings({disabled:busy})}
        {picker}
        {dragging&&<div className="draft-drop" role="status">松开以关联 Markdown 或项目 JSON</div>}
      </>}
    </div>)}
  </div>
}
type EditorProps=Props & {
  list:Awaited<ReturnType<typeof projects>>
  feedbackProps:FeedbackProps
  blocked:React.MutableRefObject<boolean>
  folder?:Directory; p:Project; busy:boolean; picker:React.ReactNode; source?:Source;detach:()=>void
  onSaved:(p:Project)=>void; run:(fn:()=>Promise<void>,name?:string,propagate?:boolean)=>Promise<void>; back?:()=>void
}

function Editor({renameId,list,folder,source,detach,session,autoApply,onAuto,settings,settingsOpen,openSettings,feedbackEnabled,p:initial,initial:position,report,revisionLine,clearRevision,link,onClose,onRehearse,busy,picker,onSaved,run,blocked,feedbackProps,back}:EditorProps){
  const bodyId=useId()
  const state=useProjectDraft(initial,folder,onSaved,link,position)
  const {p,set,current,persisted,id,select,queue,confirmation,setConfirmation,applied,history,undo,remember,redo,forward,
    saveStatus,saveError,pendingSave,fail,conflict,choices,pick,settle,change,flush,
    directory,folderName,branch,showBranch,incoming,reviewDirectory,syncDraft,syncError}=state
  const fields=useRef<HTMLDivElement>(null)
  const [tab,setTab]=useState<'edit'|'review'|'versions'>(!revisionLine&&report?.studio?.project===initial.id?'review':'edit')
  const nameInput=useRef<HTMLInputElement>(null)
  const focusName=useRef(renameId===initial.id)
  useEffect(()=>{
    if(!busy&&focusName.current&&nameInput.current){
      focusName.current=false
      nameInput.current.focus()
      nameInput.current.select()
    }
  },[busy])
  const [tools,openTools]=useState<EditorTool|'consistency'|'gallery'>()
  const [over,draggingImages]=useState(false)
  const [proposal,preview]=useState<Proposal>()
  const {grant,setGrant,linkControl}=useProjectLink(session?.sessionId,p.id,p.draft,id,select)
  const [expanded,expand]=useState(!session||report?.studio?.project===initial.id)
  const [inspected,inspectLayer]=useState<{page:string;object:string;more?:string[]}>()
  const [toolHost,setToolHost]=useState<HTMLDivElement|null>(null)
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
  const draft=p.draft, idx=Math.max(0,draft.pages.findIndex(s=>s.id===id)), page=draft.pages[idx]
  const speech=feedback(report,p.id,page.id)
  const checks=suggestions(speech)
  const original=link?.project===p.id ? p.versions.find(v=>v.id===link.version):undefined
  const trial=useMemo(()=>{
    if(report?.studio?.project!==p.id||tab!=='review'&&tools!=='gallery')return
    const recorded=p.versions.find(v=>v.id===report.studio?.version)
    const pages=tools==='gallery'?draft.pages.flatMap((page,i)=>page.hidden?[]:[i+1]):[idx+1]
    return rehearsalAudit(draft,p.id,report,pages,recorded?.deck)
  },[report,p,tab,tools,draft,idx])
  const trialPage=trial?.pages.find(row=>row.number===idx+1)
  const total=useMemo(()=>presentationSeconds(draft.pages),[draft.pages])
  const [planner]=useState(()=>draftPlanner())
  const mathReady=useFormulas(draft)
  const autoNow=useRef(autoApply)
  autoNow.current=autoApply
  const [epoch,refresh]=useState(0)
  const outlineWindow=(index:number)=>{
    const count=Math.min(8,draft.pages.length)
    const start=Math.max(0,Math.min(index-2,draft.pages.length-count))
    return Array.from({length:count},(_,offset)=>start+offset)
  }
  const [visiblePages,setVisiblePages]=useState<Set<number>>(()=>new Set(outlineWindow(idx)))
  useEffect(()=>{
    setVisiblePages(previous=>{
      const next=new Set(previous)
      for(const i of outlineWindow(idx))next.add(i)
      return next.size===previous.size?previous:next
    })
  },[idx,draft.pages.length])
  const {sections,results}=useMemo(()=>planner(draft,idx,false,visiblePages),[planner,draft,idx,epoch,mathReady,visiblePages])
  const audit=results[idx].sheet!
  const free=page.canvas?.mode==='free'
  const canvasObjects=useMemo(()=>new Map(page.canvas?.items.map(item=>[canvasId(item),item])),[page.canvas])
  const targetLayer=inspected?.page===page.id&&canvasObjects.has(inspected.object)?inspected:undefined
  const multiple=targetLayer?.more?.filter(id=>canvasObjects.has(id)).length??0
  function chooseLayer(object:string,more?:string[]){
    inspectLayer(object?{page:page.id,object,more}:undefined)
  }
  useEffect(()=>{if(fields.current)fields.current.scrollTop=0},[page.id,targetLayer?.object,multiple])
  useEffect(()=>{
    prefetchPreview(draft,idx-1)
    prefetchPreview(draft,idx+1)
  },[draft,idx,mathReady])
  const otherErrors=results.flatMap(({sheet,pending},index)=>pending||index===idx?[]:
    (sheet?.errors??[]).filter(error=>!redundantNotice(error)).map(error=>({id:draft.pages[index].id,index,error})))
  const shownErrors=audit.errors.filter(error=>!redundantNotice(error))
  const outline=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(proposal || !outline.current)return
    const root=outline.current
    // Keep a small overscan in both the horizontal and vertical outline.
    const observer=new IntersectionObserver(entries=>{
      setVisiblePages(previous=>{
        const pages=new Set(previous)
        for(const entry of entries){
          const i=Number((entry.target as HTMLElement).dataset.index)
          if(entry.isIntersecting)pages.add(i)
          else pages.delete(i)
        }
        return pages.size===previous.size&&[...pages].every(i=>previous.has(i))?previous:pages
      })
    },{root,rootMargin:'180px'})
    for(const element of root.querySelectorAll('button[data-index]'))observer.observe(element)
    return ()=>observer.disconnect()
  },[proposal,draft.pages.map(p=>p.id).join(',')])
  async function formatAll(){
    await prepareFormulas(draft)
    if(current.current.draft!==draft)return
    const cleaned=reconcile(draft,{...draft,pages:draft.pages.map(s=>s.adjustments?{...s}:s)})
    if(reportRepair(cleaned))change({...checkpoint(p,'重排前'),draft:cleaned})
    const finish=startMetric('layout',p.id,cleaned)
    const all=planner(cleaned,idx,true)
    finish(!all.errors.length)
    refresh(n=>n+1)
    setConfirmation({text:all.errors.length?'全稿检查 · '+all.errors.length+' 处待调整':'已重排 '+draft.pages.length+' 页'})
  }
  useSessionWork(session,'candidate',proposal?proposal.reason+' · 改稿待确认':'','attention')
  const [delivery,setDelivery]=useState<'reading'|'check'>()
  blocked.current=!!delivery||!!tools||!!incoming||!!syncError||pendingSave||!!proposal||!!conflict
  const scopeNow=useRef(grant)
  scopeNow.current=grant
  const {cache,exporting,exportError,setExportError,output,readingOutput,inspect,report:exportReview,closeReport}=useStudioExport(state,planner,idx,grant,scopeNow)
  const [selection,setSelection]=useState<{deck:Deck;refs:ElementReference[];highlight?:ElementReference}>({deck:draft,refs:[]})
  const advance=useRef<(()=>boolean)|null>(null)
  const [playback,setPlayback]=useState<(PreviewPlayback&{done:boolean})|null>(null)
  useEffect(()=>setPlayback(null),[draft,idx])
  const references=selection.deck===draft?selection.refs:[]
  const focusRequest=useRef<Quotes['focusRequest']['current']>(undefined)
  useEffect(()=>setSelection({deck:draft,refs:[]}),[draft,session?.sessionId])
  useEffect(()=>{
    if(!revisionLine)return
    clearRevision?.()
    const line=speech.find(item=>item.id===revisionLine&&item.page===position)
    if(!session||!line){fail('试讲原页已不可用，未添加引用');return}
    const key=crypto.randomUUID()
    const excerpt=['试讲原话：'+line.text,line.question&&'现场追问：'+line.question].filter(Boolean).join('\n')
    setSelection({deck:draft,refs:[{key,number:idx+1,label:line.question?'试讲追问':'试讲原话',excerpt,box:{x:0,y:0,w:1280,h:720},elements:[]}]})
    if(document.activeElement===document.body)focusRequest.current={key,source:document.body}
  },[revisionLine])
  const cloud=useProjectCloud(state,!!(busy||delivery||proposal||exporting||tools==='consistency'),settingsOpen,()=>openSettings('storage'))
  const {binding,compare,setCompare,reset}=useStudioAgent(state,{
    linkControl,cloud:cloud.cloud,
    quotes:{references,focusRequest,consume:keys=>setSelection(previous=>({...previous,refs:previous.refs.filter(ref=>!ref.key||!keys.includes(ref.key))})),
      clear:()=>setSelection({deck:draft,refs:[]}),
      remove:ref=>setSelection({deck:draft,refs:references.filter(item=>item!==ref)}),
      locate:ref=>{
        if(!binding.anchor.current?.getClientRects().length)session?.open()
        go(draft.pages[ref.number-1].id);setSelection({deck:draft,refs:references,highlight:{...ref}})
        requestAnimationFrame(()=>binding.anchor.current?.querySelector<SVGSVGElement>('.draft-select')?.focus({preventScroll:true}))}},
    session,report,autoApply,feedbackEnabled,busy:busy||!!delivery||tools==='consistency',tab,idx,sections,grant,scopeNow,proposal,preview,output,saveNative
  })
  const autoExpanded=useRef(false)
  useEffect(()=>{
    if(!session)return
    const root=binding.anchor.current
    if(!root)return
    const syncWidth=()=>{
      const wide=root.clientWidth>=1200
      if(wide===autoExpanded.current)return
      autoExpanded.current=wide
      expand(wide)
    }
    const observer=new ResizeObserver(syncWidth)
    observer.observe(root)
    syncWidth()
    return ()=>observer.disconnect()
  },[session,binding.anchor])
  const {adopt,disconnect,saveAsFolder,bindSource,retry}=useFolderSync(state,!!(busy||proposal||exporting),followEdit)
  function reportRepair(deck:Deck){
    const stats=repairs.get(deck)
    if(stats)startMetric('layout.repair',p.id,deck)(true,stats)
    return stats
  }
  function edit(diff:Partial<Deck>){
    const next='pages' in diff&&repairs.has(diff as Deck)?diff as Deck:reconcile(draft,{...draft,...diff})
    const base=reportRepair(next)?checkpoint(p,'布局更新前'):p
    change({...base,draft:next})
  }
  const previewMetric=useRef<ReturnType<typeof startMetric>|undefined>(undefined)
  useEffect(()=>{
    const finish=previewMetric.current
    if(!finish)return
    previewMetric.current=undefined
    requestAnimationFrame(()=>finish(true))
  },[draft])
  function changeLayer(change:LayerChange){
    if(lockedTools||current.current.draft!==draft)return
    try{
      const {diff,id}=editCanvasLayer(page,change)
      update(diff);inspectLayer({page:page.id,object:id})
    }catch(error){fail(message(error))}
  }
  function update(diff:Partial<Page>){
    previewMetric.current=startMetric('preview',p.id,draft)
    edit(changePage(draft,page,[newDraft(page,diff)]))
  }
  function adjust(elements:ElementPatch[]){
    try{
      if(current.current.draft!==draft||lockedTools)throw Error('页面已变化，请重新选择元素')
      edit(applyBatch(draft,{updates:[{number:idx+1,elements}]},{scope:'page',numbers:[idx+1]}).deck)
      return true
    }catch(error){fail(message(error));return false}
  }
  function revise(value:Diagram|null){
    try{
      if(current.current.draft!==draft||lockedTools)throw Error('页面已变化，请重新选择图解')
      edit(changePage(draft,page,[reviseDiagram(page,value)]))
      return true
    }catch(error){fail(message(error));return false}
  }
  function canvasImage(item:CanvasItem){
    if(item.kind!=='image'||item.locked)return null
    return <ReplaceImage pick={file=>void run(async()=>{
      const pic=await picture(file,2400)
      const ref='assets/'+await assetId(pic)+(pic.data.startsWith('data:image/svg')?'.svg':pic.data.startsWith('data:image/gif')?'.gif':pic.data.startsWith('data:image/png')?'.png':'.jpg')
      if(!page.canvas||current.current.draft!==draft)throw Error('页面已变化，请重新选择图片')
      const canvas={...page.canvas,items:page.canvas.items.map(node=>node===item?{...item,ref}:node)}
      const next=prune({...changePage(draft,page,[{...page,canvas}]),assets:{...draft.assets,[ref]:pic}})
      if(Object.values(next.assets??{}).reduce((sum,image)=>sum+image.data.length,0)>35e6)throw Error('图片合计过大，请缩小后重试')
      edit(next)
    },'替换画布图片')}/>
  }
  const figures=page.course?.images.filter(item=>item.role==='figure')??[]
  function chooseKind(kind:keyof typeof courseKinds){
    const course={...page.course,kind,images:page.course?.images??[]}
    if(!(kind.startsWith('figure-')||kind==='defense-roadmap'||kind==='defense-columns')||!page.picture||figures.length)return update({layout:'course',course})
    const ref='assets/'+crypto.randomUUID()+(page.picture.data.startsWith('data:image/svg')?'.svg':page.picture.data.startsWith('data:image/gif')?'.gif':page.picture.data.startsWith('data:image/png')?'.png':'.jpg')
    const assets={...draft.assets,[ref]:page.picture}
    const next=newDraft(page,{layout:'course',picture:undefined,course:{...course,images:[...course.images,{role:'figure',ref}]}})
    edit({...changePage(draft,page,[next]),assets})
  }
  function setFigures(images:Reference[],assets=draft.assets){
    if(!page.course)return
    if(page.course.images.filter(item=>item.role!=='figure').length+images.length>32)throw Error('页面素材超过上限')
    const course={...page.course,images:[...page.course.images.filter(item=>item.role!=='figure'),...images]}
    const next=changePage(draft,page,[{...page,course,picture:undefined}])
    const kept=prune({...next,assets}).assets
    if(Object.values(kept??{}).reduce((sum,pic)=>sum+pic.data.length,0)>35e6)throw Error('图片合计过大，请缩小后重试')
    edit({...next,assets:kept})
  }
  async function addFigures(files:File[],replace?:number){
    const assets={...draft.assets},images=figures.slice()
    if(files.length+images.length-(replace===undefined?0:1)>6)throw Error('每组最多六张图')
    for(const file of files){
      const pic=await picture(file,2400)
      const ref='assets/'+await assetId(pic)+(pic.data.startsWith('data:image/svg')?'.svg':pic.data.startsWith('data:image/gif')?'.gif':pic.data.startsWith('data:image/png')?'.png':'.jpg')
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
  const lockedTools=!!(busy||proposal||conflict||incoming||settingsOpen||exporting)
  function commitPages(pages:Page[],active:string,text:string){
    if(lockedTools||current.current.draft!==draft)throw Error('项目已变化，请重新打开编辑工具')
    const next={...draft,pages}
    for(const [i,item] of pages.entries()){
      if(!item.animations?.length||item===draft.pages[i])continue
      const previous=draft.pages.findIndex(p=>p.id===item.id)
      if(previous<0)continue
      const old=draft.pages[previous]
      if(old.body===item.body&&old.title===item.title&&old.source===item.source)continue
      const after=layout(next,i).items
      const prior=layout(draft,previous).items
      const animations=item.animations.map(a=>{
        const origin=prior.find(n=>n.id===a.target)
        if(!origin)return a
        if(origin.kind!=='text'){
          if(!after.some(n=>n.id===a.target))throw Error('第 '+(i+1)+' 页会丢失动画目标，请先调整动画')
          return a
        }
        const peers=(items:typeof prior)=>items.filter(n=>n.kind==='text'&&n.role===origin.role&&n.origin?.field===origin.origin?.field)
        const before=peers(prior),now=peers(after)
        const match=before.length===now.length?now[before.indexOf(origin)]:after.find(n=>n.id===a.target)
        if(!match?.id)throw Error('第 '+(i+1)+' 页文字重新分行，无法确定动画目标，请先调整动画')
        return {...a,target:match.id}
      })
      pages[i]={...item,animations}
    }
    edit({pages});go(active);setConfirmation({text})
    return current.current.draft
  }
  function editable(target:EventTarget|null){
    return target instanceof Element&&!!target.closest('input,textarea,select,[contenteditable],[role="textbox"],[role="combobox"]')
  }
  function images(files:File[]){
    if(lockedTools||tools||!files.length)return
    if(free)return fail('请在画布图层中选择图片，点击「替换」')
    void run(async()=>{
      if(files.some(file=>!/^image\/(png|jpeg|gif|svg\+xml)$/i.test(file.type)&&!(/\.(png|jpe?g|gif|svg)$/i.test(file.name)&&!file.type)))
        throw Error('请选择 PNG、JPEG、GIF 或 SVG 图片')
      if(page.layout==='course'&&!page.picture&&(page.course?.kind.startsWith('figure-')||['defense-columns','defense-roadmap'].includes(page.course?.kind??''))){
        await addFigures(files)
        setConfirmation({text:'已添加 '+files.length+' 张科研配图，可撤销'})
        return
      }
      const pics=[]
      let size=draft.pages.reduce((total,s)=>total+(s.picture?.data.length??0),0)
      for(const file of files){
        const pic=await picture(file)
        size+=pic.data.length
        if(size>35e6)throw Error('配图合计过大，请先缩小图片')
        pics.push(pic)
      }
      const {pages,active}=insertImages(draft,idx,pics,files.map(f=>f.name))
      commitPages(pages,active,'已插入 '+files.length+' 张图片，可撤销')
    },'插入图片')
  }
  function navigatePages(event:KeyboardEvent<HTMLDivElement>){
    if(lockedTools||tools||event.target instanceof Element&&event.target.closest('dialog,[role="menu"]'))return
    const command=shortcut(event.nativeEvent,editable(event.target))
    if(command){
      event.preventDefault();event.stopPropagation()
      if(event.repeat)return
      if(command==='save')void run(async()=>{await flush(current.current);setConfirmation({text:'已保存'})},'保存项目')
      else if(command==='play')void run(play,'准备试讲')
      else if(command==='undo'||command==='redo')history(command==='undo')
      else if(command==='copy'||command==='add'){
        if(draft.pages.length>=maxPages)return fail('项目已达 100 页上限')
        insert(command==='copy');expand(true)
      }else openTools(command)
      return
    }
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
    if(destination){
      target.closest('.draft-stage')?.querySelector<HTMLDivElement>('.draft-paper')?.focus({preventScroll:true})
      go(destination.id)
    }
  }
  function move(delta:number){
    const pages=[...draft.pages]
    pages.splice(idx,1);pages.splice(idx+delta,0,page)
    edit({pages:preserveSections(draft,pages,false,new Set([page.id]))})
  }
  function insert(copy:boolean){
    const next=copy?continuation(page,true):blank()
    edit(changePage(draft,page,[page,next]));go(next.id);setTab('edit')
  }
  function propose(changes:Page[],reason:string,detail?:string){
    if(draft.pages.length+changes.length-1>maxPages)throw Error('拆分后超过 100 页上限')
    preview({deck:reconcile(draft,changePage(draft,page,changes),new Set([page.id])),reason,detail,index:idx,count:changes.length})
  }
  function accept(result:Proposal,automatic=false){
    if(result.native){void saveNative(result,automatic).catch(()=>{});return}
    const before=checkpoint(p,'修改前')
    const after=checkpoint({...before,draft:result.deck},result.reason)
    reportRepair(result.deck)
    change(after)
    preview(undefined)
    go(result.deck.pages[result.index].id)
    setTab('edit')
  }
  async function saveNative(result:Proposal,automatic:boolean){
    const trace=[p.id,result.deck,result.traceId] as const
    const {next,base,continued}=measuredSync('batch.snapshot',()=>taskCheckpoint(p,result.deck,(automatic?'自动应用 · ':'')+result.reason,!!result.batch,automatic?result.taskId:undefined),...trace)
    const guard=()=>{
      if(!state.live.current||!binding.allowed.current||scopeNow.current!==grant||grant.readOnly||automatic&&autoNow.current!==autoApply)
        throw new CoachError('SCOPE_CHANGED','项目关联或修改权限已变化，已停止保存',{next:'stop'})
      if(pendingSave||current.current!==p)throw new CoachError('REVISION_CONFLICT','项目已变化，请读取最新版本',{next:'read'})
      if(!result.canWrite?.())throw new CoachError('SCOPE_CHANGED','原改稿授权已失效，已停止保存',{next:'stop'})
    }
    await run(async()=>{
      const formulaPages=mathPages(result.deck).flatMap((page,index)=>hasMath(page)?[index]:[])
      if(formulaPages.length){
        await measured('batch.formula',async()=>{
          await prepareFormulas(result.deck)
          checkDeck(result.deck,formulaPages)
        },...trace)
      }
      guard()
      try{await measured('save',()=>queue.save(next,guard),p.id,next.draft,result.traceId)}catch(error){
        if(error instanceof CoachError)throw error
        if(error instanceof Conflict)throw new CoachError('REVISION_CONFLICT','已有更新版本，请核对项目',{next:'new_turn'})
        if(error instanceof Error&&error.name==='QuotaExceededError')throw new CoachError('STORAGE_FULL','本机空间不足，请清理存储',{next:'stop'})
        throw new CoachError('SAVE_FAILED','写入失败，请核对项目版本和本地存储',{next:'check_status'})
      }
      measuredSync('batch.persist',()=>{
        reportRepair(next.draft)
        persisted.current=next;current.current=next;set(next);onSaved(next)
      },...trace)
      if(directory.current)await measured('batch.sync',()=>syncDraft(next.draft,true),...trace)
      measuredSync('batch.update',()=>{
        remember(previous=>continued&&previous[0]===base?previous:[base,...previous].slice(0,50));forward([])
        followEdit(next.draft,result.followId)
        if(!automatic)setTab('edit')
        preview(undefined)
        setConfirmation({applied:true,text:continued?'已合并本次任务的修改，可一起撤销':result.batch?'已批量更新':'第 '+(result.index+1)+' 页已更新'})
      },...trace)
    },'保存会话改稿',true)
    return next.versions[0]?.task?.step??1
  }
  async function play(){
    if(!draft.name.trim())throw Error('项目名缺失 · 填写项目名')
    await prepareFormulas(draft)
    if(current.current!==p)throw Error('项目已变化，请重新试讲')
    const audit=layout(draft,idx)
    if(audit.errors.length)throw Error('第 '+(idx+1)+' 页 · '+audit.errors[0])
    const next=checkpoint(p,'进入试讲')
    if(next!==p||pendingSave){current.current=next;set(next);await flush(next)}
    const pages=next.draft.pages.filter(page=>!page.hidden)
    if(!pages.length)throw Error('请至少显示一页再试讲')
    await onRehearse(next.draft,{...bind(next),pages:next.draft.pages.map(page=>page.id)})
  }
  const [copied,markCopied]=useState(false)
  useEffect(()=>{if(copied){const timer=setTimeout(()=>markCopied(false),1600);return ()=>clearTimeout(timer)}},[copied])
  const estimate=page.notes.trim()?noteSeconds(page):0
  function switchPanel(next:typeof tab|'notes'){
    if(next!=='notes')setTab(next)
    expand(next!=='notes')
    if(session)requestAnimationFrame(()=>binding.anchor.current?.querySelector<HTMLButtonElement>('.draft-panels [aria-pressed=true]')?.focus({preventScroll:true}))
  }
  const panels=<div className="draft-tabs draft-panels" role="group" aria-label="页面面板">
    {session&&<button aria-pressed={!expanded} onClick={()=>switchPanel('notes')}>讲稿</button>}
    <button aria-pressed={expanded&&tab==='edit'} onClick={()=>switchPanel('edit')}>编辑</button>
    <button aria-label="试讲反馈" aria-pressed={expanded&&tab==='review'} onClick={()=>switchPanel('review')}>反馈{!!speech.length&&<span> · {speech.length}</span>}</button>
    <button aria-pressed={expanded&&tab==='versions'} onClick={()=>switchPanel('versions')}>版本</button>
    {session&&expanded&&<button className="draft-expand" aria-label="关闭编辑面板" title="关闭编辑面板" onClick={()=>switchPanel('notes')}><Icon name="close"/></button>}
  </div>
  const notesHeading=<span className="draft-notes-head">
    <small title={'计划 '+clock(page.seconds)+' · 双击编辑时长'} data-over={estimate>page.seconds} onDoubleClick={()=>{
      inspectLayer(undefined);expand(true);setTab('edit');requestAnimationFrame(()=>fields.current?.querySelector<HTMLInputElement>('.draft-duration input')?.focus())
    }}>
      <Icon name="clock" size={13}/>{estimate?'预计 '+(estimate<60?estimate+' 秒':clock(estimate)):'计划 '+clock(page.seconds)}{estimate>page.seconds&&<span>· 超 {estimate-page.seconds} 秒</span>}
    </small>
  </span>
  const notesField=<label className="draft-notes">
          <textarea aria-label="讲者备注" value={page.notes} maxLength={16000} rows={4} placeholder="写下这页要讲的话" onChange={e=>update({notes:e.target.value})}/>
        </label>
  const managed=directory.current?.root.kind==='managed'
  const sourceDiff=useMemo(()=>incoming&&changes(draft,incoming.deck),[incoming,draft])
  const beforeIndex=proposal?.native?proposal.index:idx
  const before=draft.pages[beforeIndex]
  const after=proposal?.deck.pages[proposal.index]
  return <div ref={binding.anchor} onKeyDown={navigatePages}
    onPaste={e=>{
      if(e.defaultPrevented||editable(e.target)||lockedTools||tools)return
      const files=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'))
      if(files.length){e.preventDefault();e.stopPropagation();images(files)}
    }}
    onDragOver={e=>{
      if(!lockedTools&&!tools&&e.dataTransfer.types.includes('Files')){
        e.preventDefault();e.dataTransfer.dropEffect='copy';draggingImages(true)
      }
    }}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))draggingImages(false)}}
    onDrop={e=>{
      draggingImages(false)
      if(!e.dataTransfer.files.length)return
      e.preventDefault();e.stopPropagation();images(Array.from(e.dataTransfer.files))
    }} className={'draft-editor'+(session?' draft-native':'')+(expanded?' expanded':'')}>
    {over&&<div className="draft-drop" role="status">松开插入图片 · 保留原有配图</div>}
    {tools==='consistency'&&!proposal&&<ConsistencyReview openView={openTools} deck={draft} number={idx+1} disabled={lockedTools||pendingSave||!!syncError}
      close={()=>openTools(undefined)} apply={(next,numbers)=>{
        if(lockedTools||pendingSave||syncError||current.current!==p)throw Error('项目已变化，请重新打开统一排版')
        checkDeck(next,numbers.map(n=>n-1))
        change(checkpoint({...checkpoint(p,'统一排版前'),draft:next},'统一排版'))
        openTools(undefined)
        void flush(current.current).then(()=>setConfirmation({text:`已统一 ${numbers.length} 页的排版，可一次撤销`})).catch(()=>{})
      }}/>}
    {tools==='gallery'&&!proposal&&<SlideGallery openView={openTools} trial={trial} deck={draft} active={idx+1} close={()=>openTools(undefined)} go={target=>{
      openTools(undefined);go(target)
    }}/>}
    {tools&&tools!=='consistency'&&tools!=='gallery'&&!proposal&&<EditorTools openView={openTools} mode={tools} deck={draft} id={page.id} close={()=>openTools(undefined)} go={(target,hit)=>{
      go(target)
      if(hit?.elementId)inspectLayer({page:target,object:hit.elementId})
      if(hit?.field==='notes'&&session&&binding.anchor.current!.clientWidth<=880)expand(false)
      if(hit?.field==='notes')requestAnimationFrame(()=>{
        const el=binding.anchor.current?.querySelector<HTMLTextAreaElement>('.draft-notes textarea')
        el?.focus();el?.setSelectionRange(hit.at,hit.end)
      })
    }} commit={commitPages}/>}
    {settings({draft,edit,project:!incoming&&!syncError&&!pendingSave?cloud.project:undefined,readOnly:!!grant.readOnly,onReadOnly:(readOnly:boolean)=>{setSelection({deck:draft,refs:[]});setGrant({...grant,readOnly})},disabled:busy||pendingSave||!!exporting||!!proposal||!!conflict,
      clearCache:()=>cache.clear(),folder:directory.current?.root.kind==='directory'?folderName:undefined,branch,
      readBranch:async()=>showBranch(await gitHead(directory.current!.root))},p.id)}
    {!proposal&&<header className="draft-toolbar">
      {!session&&!back&&<Tool icon="left" label="返回演讲" disabled={busy} onClick={()=>void run(async()=>{
        if(pendingSave)await flush(p)
        onClose()
      })}/>}
      <FileMenu disabled={busy} label="切换项目">
        <fieldset disabled={pendingSave}>{picker}</fieldset>
        {!source&&!folderName&&<div className="draft-pop-group">
          <button disabled={pendingSave||!!conflict} onClick={()=>void run(async()=>{
            await manageProject({...p,revision:queue.base})
            window.dispatchEvent(new CustomEvent('coach-source-linked',{detail:p.id}))
          },'迁移当前项目')}><Icon name="save"/>迁移当前项目到默认目录</button>
          <button disabled={pendingSave} onClick={()=>void run(()=>bindSource(true),'关联项目 JSON')}><Icon name="link"/>关联项目 JSON <small>双向同步</small></button>
          <button disabled={pendingSave} onClick={()=>void run(()=>bindSource(false),'关联源稿目录')}><Icon name="link"/>关联当前项目到目录</button>
          <button disabled={pendingSave} title="选择空目录" onClick={()=>void run(saveAsFolder,'保存源稿目录')}><Icon name="save"/>另存为源稿目录 <small>双向同步</small></button>
        </div>}
      </FileMenu>
      <input ref={nameInput} className="draft-name" aria-label="项目名" title={draft.name+' · '+saveStatus+' · 点击重命名'} disabled={busy}
        placeholder="项目名" maxLength={120} value={draft.name} onChange={e=>edit({name:e.target.value})}/>
      <span className="draft-state" role="status" aria-label={saveStatus} title={applied||saveStatus}
        data-applied={!!applied&&saveStatus==='已保存'}>
        {saveStatus==='保存中'?<i className="draft-saving" aria-hidden="true"/>:
          saveStatus==='未保存'?<Icon name="warning"/>:null}
      </span>
        <fieldset className="draft-tools" disabled={busy}>
          <div className="draft-actions">
            <Tool label="重新排版" icon="reflow" onClick={formatAll}/>
            <label className="draft-theme" title={'整稿主题 · '+(draft.design?.visual?.system?systems[draft.design.visual.system].name:themes[draft.theme])}>
              <i data-theme={draft.theme} style={draft.design?.visual?.system?{background:'#'+systems[draft.design.visual.system].palette.accent}:undefined} aria-hidden="true"/>
              <span>{draft.design?.visual?.system?'专业':themes[draft.theme]}</span>
              <select aria-label="主题" value={draft.design?.visual?.system?'system-'+draft.design.visual.system:draft.theme} onChange={e=>{
                const value=e.target.value,system=value.startsWith('system-')?value.slice(7) as SystemId:undefined
                const design={...draft.design,visual:{...draft.design?.visual,system}}
                if(!system)delete design.visual.system
                edit(system?{design}:{theme:value as Deck['theme'],...(draft.design?.visual?.system&&{design})})
              }}>
                {Object.entries(themes).map(([k,v])=><option value={k} key={k}>{v}</option>)}
                <optgroup label="专业视觉系统">{Object.entries(systems).map(([k,v])=><option value={'system-'+k} key={k}>{v.name}</option>)}</optgroup>
              </select>
            </label>
          </div>
          <div className="draft-turn">
            <Tool label="上一张" icon="left" disabled={!idx} onClick={()=>go(draft.pages[idx-1].id)}/>
            <div className="draft-jump" title="跳转到幻灯片">
              <span className="draft-number"><span aria-hidden="true">{idx+1}</span>
              <input key={page.id} aria-label="跳到页码" inputMode="numeric" defaultValue={idx+1} maxLength={3} onFocus={e=>e.target.select()}
                onKeyDown={e=>{if(e.key==='Escape'){e.currentTarget.value=String(idx+1);e.currentTarget.blur()}
                  if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}}}
                onBlur={e=>{const n=Number(e.currentTarget.value);e.currentTarget.value=String(idx+1);if(Number.isInteger(n)&&draft.pages[n-1])go(draft.pages[n-1].id)}}/></span>
              <span aria-hidden="true">/</span><span className="draft-total">{draft.pages.length}</span>
              <select aria-label="选择幻灯片" value={page.id} onChange={e=>go(e.target.value)}>
                {draft.pages.map((s,i)=><option key={s.id} value={s.id}>{i+1}　{sections[i]} {s.title||'未命名页'}</option>)}
              </select>
            </div>
            <Tool label="下一张" icon="right" disabled={idx===draft.pages.length-1} onClick={()=>go(draft.pages[idx+1].id)}/>
          </div>
          <div className="draft-actions">
            <Tool label="撤销" icon="undo" disabled={!undo.length} onClick={()=>history(true)}/>
            <Tool label="重做" icon="redo" disabled={!redo.length} onClick={()=>history(false)}/>
          </div>
        </fieldset>
      <div className="draft-actions">
        {session&&<ScopePicker binding={binding} draft={draft} grant={grant} change={value=>{setSelection({deck:draft,refs:[]});setGrant(value)}} autoApply={autoApply} onAuto={onAuto}/>}
        <ExportMenu disabled={busy||!!exporting} onExport={format=>output(format)} inspect={inspect} batch={<MultiExport list={list} current={p}/>}>
          <button disabled={lockedTools} onClick={()=>setDelivery('check')}>导出并核对排版</button>
          <button disabled={lockedTools} onClick={()=>setDelivery('reading')}>制作阅读版</button>
          <button onClick={()=>void run(()=>downloadSource(draft),'打包源稿与素材')}>源稿与素材 <small>ZIP</small></button>
          <button onClick={()=>download(draft,JSON.stringify(draft),'.json')}>项目备份 <small>JSON · 含配图</small></button>
          <button onClick={()=>download(draft,markdown(draft),'.md')}>纯文字 <small>Markdown</small></button>
        </ExportMenu>
        <Button size="sm" className="draft-primary" aria-label="进入试讲" title="进入试讲" variant="primary" disabled={busy}
          icon={<Icon name="play" size={18}/>} onClick={()=>void run(play,'准备试讲')}/>
        <SettingsButton disabled={busy} open={settingsOpen} onClick={()=>openSettings()}/>
      </div>
    </header>}
    {!!state.recovery.length&&!proposal&&!conflict&&<section className="draft-conflict" aria-label="恢复草稿">
      {state.recovery.map(entry=><div className="draft-row" key={entry.key}>
        <span>未提交草稿 · {new Date(entry.pending.at).toLocaleString()} · {entry.pending.draft.pages.length} 页
          {entry.pending.base!==queue.base?' · 项目版本已变化，建议另存副本':''}</span>
        <button disabled={busy||pendingSave||entry.pending.base!==queue.base} onClick={()=>void run(()=>state.recover(entry,'apply'),'恢复修改')}>恢复并保存</button>
        <button disabled={busy||pendingSave} onClick={()=>void run(()=>state.recover(entry,'copy'),'另存恢复副本')}>另存副本</button>
        <button disabled={busy} onClick={()=>{if(window.confirm('丢弃这份未提交草稿？'))void run(()=>state.recover(entry,'discard'),'丢弃恢复稿')}}>丢弃</button>
      </div>)}
    </section>}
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

    {proposal?.picking&&proposal.alternatives?<DesignChoices key={proposal.traceId} number={proposal.index+1} choices={proposal.alternatives}
      onClose={()=>{reset(x=>x+1);preview(undefined)}}
      onPick={i=>{
        const choice=proposal.alternatives?.[i]
        if(!choice||!proposal.canWrite?.()){preview(undefined);fail('选稿权限或项目已变化，请重新预览');return}
        setCompare('both');preview({...proposal,picking:false,deck:choice.deck,reason:`第 ${proposal.index+1} 页 · ${choice.label}`})
      }}/>:proposal ?
      <div className="draft-diff">
        <div className="draft-row draft-decision"><h2>{proposal.native&&!proposal.batch?'第 '+(proposal.index+1)+' 页 · '+sections[proposal.index]:proposal.reason}</h2>
          {proposal.alternatives&&<button disabled={busy} onClick={()=>preview({...proposal,picking:true})}>重选方案</button>}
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
        <div className="draft-tool-strip"><div className="draft-deck-tools" role="group" aria-label="全稿工具">
          <Tool label="加页" icon="add" disabled={draft.pages.length>=maxPages} onClick={()=>{insert(false);if(session)expand(true)}}/>
          <Tool label="全稿对照" icon="gallery" disabled={lockedTools} onClick={()=>openTools('gallery')}/>
          <Tool label="页面管理" icon="pages" disabled={lockedTools} onClick={()=>openTools('pages')}/>
          <Tool label="统一排版" icon="align" disabled={lockedTools||pendingSave||!!syncError} onClick={()=>openTools('consistency')}/>
          <Tool label="查找替换" icon="search" disabled={lockedTools} onClick={()=>openTools('search')}/>
          <span className="draft-outline-options"/>
        </div></div>
        <div id="draft-outline-pages" className="draft-outline-content">
        <PageOutline key={p.id} visible={visiblePages} onCommit={lockedTools?undefined:(pages,text,followId=page.id)=>{
          try{commitPages(pages,followId,text)}catch(error){fail((error as Error).message)}
        }} reorder={lockedTools?undefined:(from,before)=>{
          try{
            const {pages,active}=batchPages(draft,[from],'move',before)
            commitPages(pages,active,'已调整页序，可撤销')
          }catch(error){fail((error as Error).message)}
        }} outline={outline} deck={draft} results={results} sections={sections}
          active={page.id} onSelect={go} report={report} projectId={p.id}/>
        <small title="全稿预计时长"><Icon name="clock" size={14}/>{duration(total)}</small>
        </div>
        {session&&<OutlineResize/>}
      </nav>

      <div className="draft-main">
        <div className="draft-stage">
        <div className="draft-paper" tabIndex={0} title="粘贴截图或拖入图片" onClick={e=>{if(!(e.target as Element).closest('audio,video'))e.currentTarget.focus({preventScroll:true})}}
          role={session?'region':undefined} aria-label={session?'幻灯片预览':undefined}
          aria-keyshortcuts={session?'ArrowLeft ArrowUp ArrowRight ArrowDown':undefined}>
          <Preview playable deck={draft} index={idx} sheet={audit} play={playback?.done?null:playback} onPlayEnd={()=>setPlayback(prior=>prior?{...prior,done:true}:prior)}/>
        </div>
          {!busy&&!proposal&&!incoming&&!page.clip&&<SelectionLayer key={page.id} diagram={!!page.canvas?.diagram} choose={chooseLayer} changeLayer={changeLayer}
            more={targetLayer?.more} toolHost={expanded&&tab==='edit'&&targetLayer?toolHost:null}
            objects={canvasObjects} inspected={inspected?.page===page.id?inspected.object:undefined} inspect={object=>{
              inspectLayer({page:page.id,object});setTab('edit');expand(true)
              if(fields.current)fields.current.scrollTop=0
            }}
            format={!free&&(page.layout==='points'||page.layout==='compare'||page.layout==='figure'||Object.hasOwn(paperKinds,page.course?.kind??''))?(line,start,end,color)=>{
              const body=formatExcerpt(page.body,line,start,end,color)
              if(body===undefined)return fail('无法唯一定位这段正文，请在正文编辑框中调整')
              update({body})
            }:undefined} items={audit.items} number={idx+1} linked={!!session&&binding.linked} fail={fail} animations={page.animations}
            animate={(animation,removeTarget)=>{
              const list=page.animations??[]
              const first=list.findIndex(a=>a.target===animation?.target)
              const next=!animation?list.filter(a=>a.target!==removeTarget):first<0?[...list,animation]:list.map((a,i)=>i===first?animation:a)
              update({animations:next.length?next.map((a,i)=>i?a:{...a,trigger:'click'}):undefined})
            }}
            imageTools={item=>{
              const placed=canvasObjects.get(item.id!)
              if(placed)return canvasImage(placed)
              if(item.asset==='picture')return <ReplaceImage pick={file=>void run(async()=>{
                const replacement=await picture(file)
                if(current.current.draft!==draft)throw Error('页面已更新，请重新选择图片')
                update({picture:replacement,imageRef:undefined})
              })}/>
              if(!page.course?.kind.startsWith('figure-')||item.id?.startsWith('vector-'))return null
              const focus=page.course.kind==='figure-focus'
              const index=focus?0:audit.items.filter(node=>node.kind==='image'&&!node.tex&&!node.id?.startsWith('vector-')&&!canvasObjects.has(node.id!)).indexOf(item)
              const figure=figures[index]
              if(!figure||draft.assets?.[figure.ref]?.data!==item.data)return null
              return <FigureTools key={item.id} zoom={figure.zoom??(focus?200:100)}
                pick={file=>void run(()=>addFigures([file],index))}
                crop={zoom=>setFigures(figures.map((entry,at)=>at===index?{...entry,zoom,zoomY:undefined}:entry))}/>
            }}
            highlight={selection.deck===draft&&selection.highlight?.number===idx+1?selection.highlight:undefined}
            quote={(ref,source)=>{
              if(current.current!==p)throw Error('页面已变化，请重新引用')
              const refs=[...references,ref]
              if(refs.length>8||JSON.stringify(refs).length>4000000)throw Error('引用过多，请减少选区或分次发送')
              focusRequest.current=source&&ref.key?{key:ref.key,source}:undefined
              setSelection({deck:draft,refs})
            }} apply={adjust}/>}
        <div className="draft-pagebar">
          {!session&&
            <span className="draft-layout"><Icon name="slide"/>{free?'自由画布':page.layout==='course'&&page.course?courseKinds[page.course.kind]:layouts[page.layout]}</span>}
          {notesHeading}
          <div className="draft-actions" role="group" aria-label="页面操作">
            <Tool label={page.hidden?'取消隐藏页':'隐藏此页'} icon={page.hidden?'hidden':'shown'} disabled={!page.hidden&&draft.pages.filter(item=>!item.hidden).length===1} onClick={()=>update({hidden:!page.hidden})}/>
            <Tool label="上移" icon="up" disabled={idx===0} onClick={()=>move(-1)}/>
            <Tool label="下移" icon="lower" disabled={idx===draft.pages.length-1} onClick={()=>move(1)}/>
            <Tool label="复制" icon="copy" disabled={draft.pages.length>=maxPages} onClick={()=>insert(true)}/>
            <Tool label="删除页" icon="trash" disabled={draft.pages.length===1||!page.hidden&&draft.pages.filter(s=>!s.hidden).length===1} onClick={()=>{
              edit(changePage(draft,page,[]));go(draft.pages[idx+1]?.id??draft.pages[idx-1].id)
            }}/>
          </div>
        </div>
        </div>
        {session&&!expanded&&<NotesResize/>}
        {session&&!expanded&&panels}
        {notesField}
        {shownErrors.length>0&&<p role="alert">{shownErrors.join(' · ')}</p>}
        {audit.warnings.length>0&&<small className="draft-warning">{audit.warnings.join(' · ')}</small>}
        {!!otherErrors.length&&<select className="draft-issues" aria-label="跳转到排版问题" value="" onChange={event=>go(event.target.value)}>
          <option value="" disabled>其他页面 · {otherErrors.length} 处待调整</option>
          {otherErrors.map(({id,index,error},key)=><option key={key} value={id}>第 {index+1} 页 · {error}</option>)}
        </select>}
      </div>
      {session&&expanded&&<Splitter area="editor" label="调整预览与编辑区高度"/>}
      <div ref={fields} className="draft-side" onKeyDown={event=>{
        if(event.key!=='Escape'||event.defaultPrevented||event.nativeEvent.isComposing||!targetLayer||tab!=='edit')return
        if((event.target as Element).matches('input,textarea,select'))return
        event.stopPropagation();chooseLayer('');fields.current?.querySelector<HTMLButtonElement>('.draft-tabs [aria-pressed=true]')?.focus()
      }}>
        {expanded&&panels}
        {tab==='edit'?<>
          {page.canvas&&<CanvasFields changeLayer={changeLayer} items={page.canvas.items} drawing={audit.items} disabled={lockedTools} multiple={multiple}
            linked={page.canvas.diagram&&{diagram:page.canvas.diagram,revise}}
            selected={targetLayer?.object} choose={chooseLayer} tools={targetLayer&&<div className="layer-tools" ref={setToolHost}/>}
            apply={adjust} imageTools={canvasImage}/>}
          {!targetLayer&&<>
          <div className="draft-fields page-properties">
            {free?<div className="page-layout-static">版式<span>自由画布</span></div>:<label className="draft-layout-choice">版式
              <select aria-label="内容版式" value={page.layout==='course'?page.course?.kind??'text':'base:'+page.layout}
                onChange={event=>{
                  const value=event.target.value
                  if(value.startsWith('base:'))update({layout:value.slice(5) as Layout})
                  else chooseKind(value as keyof typeof courseKinds)
                }}>
                <optgroup label="基础">{Object.entries(layouts).filter(([key])=>key!=='course').map(([key,label])=><option key={key} value={'base:'+key}>{label}</option>)}</optgroup>
                <optgroup label="答辩">{Object.entries(defenseKinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</optgroup>
                <optgroup label="科研">{Object.entries(paperKinds).filter(([key])=>!Object.hasOwn(defenseKinds,key)).map(([key,label])=><option key={key} value={key}>{label}</option>)}</optgroup>
                <optgroup label="课程">{Object.entries(courseKinds).filter(([key])=>!Object.hasOwn(paperKinds,key)).map(([key,label])=><option key={key} value={key}>{label}</option>)}</optgroup>
              </select>
            </label>}
            <DurationInput key={page.id+':'+page.seconds} seconds={page.seconds} save={seconds=>update({seconds})}/>
            <label>编号<select aria-label="编号方式" value={page.section!==undefined?'manual':page.chapter?'chapter':page.group?'group':'auto'} onChange={e=>{
              const mode=e.currentTarget.value
              const prior=draft.pages[idx-1]
              update({chapter:mode==='chapter'?true:undefined,group:mode==='group'&&prior&&!prior.section?prior.group||prior.id:undefined,
                section:mode==='manual'?sections[idx]:mode==='group'&&prior?.section?prior.section:undefined})
            }}>
              <option value="auto">自动递增</option>
              <option value="chapter" disabled={idx===0}>开启新章</option>
              <option value="group" disabled={idx===0}>沿用上一节</option>
              <option value="manual">固定编号</option>
            </select></label>
            <label>节号<input aria-label="标题节号" readOnly={page.section===undefined} value={page.section??sections[idx]}
              maxLength={7} placeholder="2.3" onChange={e=>update({section:e.target.value})}/></label>
          </div>
          {!free&&page.layout==='course'&&page.course?.kind==='pivot'&&
            <PivotFields key={page.id+JSON.stringify(page.pivot)} page={page} update={update} fail={fail}/>}
          {!free&&page.layout==='course'&&page.course?.kind==='chart'&&
            <ChartFields system={!!draft.design?.visual?.system} items={audit.items} key={page.id+JSON.stringify(page.chart)} page={page} update={update} fail={fail}/>}
          <AnimationPanel key={page.id} page={page} items={audit.items} update={update} playing={!!playback&&!playback.done}
            manual={!!playback?.manual&&!playback.done}
            step={()=>playback?.manual&&!playback.done?advance.current?.():setPlayback({animations:page.animations??[],token:Date.now(),done:false,manual:advance})}
            play={()=>setPlayback(playback&&!playback.done?null:{animations:page.animations??[],token:Date.now(),done:false})}/>
          {!free&&<>
          {draft.design?.defense&&page.course&&Object.hasOwn(paperKinds,page.course.kind)&&!frontKinds.includes(page.course.kind)&&
            <label className="draft-inline">本页页眉<select aria-label="本页页眉" value={page.headerMode??''}
              onChange={e=>update({headerMode:(e.target.value||undefined) as Page['headerMode']})}>
              <option value="">跟随全稿</option>
              {Object.entries(pageHeaders).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </select></label>}
          <label className="draft-inline">标题<input aria-label="页面标题" maxLength={160} value={page.title} placeholder="这页要讲清什么？"
            onChange={e=>update({title:e.target.value})} onBlur={e=>{const h=heading(e.target.value);if(h.section)update({...h,chapter:undefined,group:undefined})}}/></label>
          {(page.layout==='figure'||page.layout==='course'&&['poster','plate'].includes(page.course?.kind??''))&&<div className="draft-row">配图
            <InputFile label={page.picture?'更换图片':'添加图片'} accept="image/png,image/gif,image/jpeg,image/svg+xml" onPick={files=>void run(async()=>update({picture:await picture(files[0])}))}/>
            {page.picture&&<button onClick={()=>update({picture:undefined,imageRef:undefined})}>移除图片</button>}
          </div>}
          {page.layout==='course'&&(page.course?.kind.startsWith('figure-')||['defense-columns','defense-roadmap'].includes(page.course?.kind??''))&&<div>
            <div className="draft-row">科研配图 · {figures.length}
              <InputFile label="添加科研图片" multiple accept="image/png,image/gif,image/jpeg,image/svg+xml" onPick={files=>void run(()=>addFigures(files))}/>
              {page.picture&&!figures.length&&<button onClick={()=>update({picture:undefined})}>移除原图</button>}
            </div>
            {figures.map((image,index)=>{
              const modify=(diff:Partial<Reference>)=>setFigures(figures.map((item,at)=>at===index?{...item,...diff}:item))
              const zoom=image.zoom??(page.course?.kind==='figure-focus'?200:100)
              return <div key={index} className="draft-figure">
                <div className="draft-row">
                  {draft.assets?.[image.ref]&&<img src={draft.assets[image.ref].data} alt={'图 '+(index+1)}/>}
                  <InputFile label={'替换图 '+(index+1)} accept="image/png,image/gif,image/jpeg,image/svg+xml" onPick={files=>void run(()=>addFigures(files,index))}/>
                  {index>0&&<button onClick={()=>{const next=figures.slice();next.splice(index,1);next.splice(index-1,0,image);setFigures(next)}}>前移</button>}
                  {page.course?.kind.startsWith('figure-')&&draft.assets?.[image.ref]&&<button title="按可见内容裁剪，保留原图" onClick={event=>{
                    const img=event.currentTarget.parentElement?.querySelector('img')
                    const frame=img&&trimFigure(img)
                    if(frame)modify(frame)
                    else setConfirmation({text:'没有可裁剪的白边'})
                  }}>去白边</button>}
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
            <div className="draft-row draft-typography">
              <label htmlFor={bodyId}>{page.layout==='cover'?'副标题':'正文'}</label>
          {(page.layout!=='course'||Object.hasOwn(paperKinds,page.course?.kind??'')||['columns','flow','code','plate','text','cycle','branch','context'].includes(page.course?.kind??''))&&<>
            {['figure-top','figure-pair','figure-grid'].includes(page.course?.kind??'')&&
              <select aria-label="图下说明" title="图下说明" value={page.figureNotes??''} onChange={e=>update({figureNotes:(e.target.value||undefined) as Page['figureNotes']})}>
                <option value="">自动布局</option><option value="block">整组居中</option><option value="center">逐行居中</option>
                <option value="left">靠左</option>{page.course?.kind!=='figure-grid'&&<option value="right">右下要点</option>}
              </select>}
            <select aria-label="正文字体" value={page.font??''} onChange={e=>update({font:e.target.value||undefined})}>
              <option value="">默认 · {draft.defaultFont??draft.design?.visual?.typography?.body??typography.font}</option>{pageFonts.map(font=><option key={font}>{font}</option>)}
            </select>
            {page.layout!=='cover'&&page.layout!=='compare'&&page.course?.kind!=='context'&&<select aria-label="正文字号" value={page.textSize??''} onChange={e=>update({textSize:Number(e.target.value)||undefined})}>
              <option value="">自动字号</option>{Array.from({length:19},(_,i)=><option key={i} value={14+i}>{14+i} 磅</option>)}
            </select>}
            <input type="color" aria-label="正文颜色" value={'#'+(page.textColor??'263C40')} onChange={e=>update({textColor:e.target.value.slice(1)})}/>
            {page.textColor&&<button onClick={()=>update({textColor:undefined})}>还原颜色</button>}
          </>}
              {page.layout!=='compare'&&!(page.layout==='course'&&['table','chart','poster','agenda','divider','summary','closing'].includes(page.course?.kind??''))&&
                <label className="draft-spacing">段距<select aria-label="段距" value={page.paragraphGap??''}
                  onChange={event=>update({paragraphGap:event.target.value===''?undefined:Number(event.target.value)})}>
                  <option value="">自动</option>
                  {paragraphGaps.map(gap=><option key={gap} value={gap}>{gap} 磅</option>)}
                </select></label>}
            </div>
            {['paper-table','defense-schedule'].includes(page.course?.kind??'')&&<label className="draft-row">列宽比例
              <input aria-label="列宽比例" placeholder="自动，例如 50 25 25" key={page.id+page.body.match(/^@widths .*/m)?.[0]}
                defaultValue={page.body.match(/^@widths (.*)/m)?.[1]??''}
                onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
                onBlur={e=>{
                  const input=e.currentTarget,value=input.value.trim()
                  const cols=page.body.split('\n').find(line=>line.trim().startsWith('|'))?.trim().slice(1,-1).split(/(?<!\\)\|/).length
                  const ratios=value.split(/\s+/).map(Number)
                  if(value&&(ratios.length!==cols||ratios.some(v=>!Number.isFinite(v)||v<=0||v>1000))){
                    input.value=input.defaultValue
                    return fail('请按列数填写正数比例，用空格分隔')
                  }
                  const body=(value?'@widths '+ratios.join(' ')+'\n':'')+page.body.replace(/^@widths .*\n?/m,'')
                  if(body!==page.body)update({body})
                }}/>
            </label>}
            <textarea onKeyDown={e=>{
              const input=e.currentTarget,a=input.selectionStart,b=input.selectionEnd
              if(!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='b'||a===b)return
              e.preventDefault()
              const text=page.body.slice(a,b)
              if(/[\n|]/.test(text))return fail('请在同一行或同一单元格内选词')
              const inside=a>=2&&page.body.slice(a-2,a)==='**'&&page.body.slice(b,b+2)==='**'
              const wrapped=/^\*\*[^*]+\*\*$/.test(text)
              if(!wrapped&&text.includes('**'))return fail('请选中完整的加粗片段')
              const value=wrapped?text.slice(2,-2):inside?text:'**'+text+'**'
              const body=page.body.slice(0,inside?a-2:a)+value+page.body.slice(inside?b+2:b)
              if(body.length<=8000)update({body})
            }} id={bodyId} aria-label={page.layout==='cover'?'副标题':'正文'} rows={5} maxLength={8000} value={page.body}
              placeholder={page.layout==='course'?'### 小标题，**结论** 单独成行':page.layout==='compare'?'分两行写，例如\n观察：记录到了什么\n推断：证据支持什么':'每行一条，自动编号'}
              onChange={e=>update({body:e.target.value})}/>
          </div>
          </>}
          <div className="draft-fields page-properties">
            <label>动画<select aria-label="PPT 动画" value={page.effect??''} onChange={e=>update({effect:e.target.value as Page['effect']||undefined})}>
              <option value="">无动画</option><option value="appear">末行点击出现</option>
              <optgroup label="转场">{Object.entries(transitions).map(([key,{label}])=><option key={key} value={key}>{label}</option>)}</optgroup>
            </select></label>
            <label title="标题链接">链接<input placeholder="添加链接" aria-label="标题链接" value={page.link??''} onChange={e=>update({link:e.target.value||undefined})}/></label>
          </div>
          {!free&&page.imageRef && !page.picture&&<small>原稿配图 {page.imageRef.split('/').pop()}。请用图文版式补图。</small>}
          {!free&&page.layout==='compare'&&page.body.trim()&&!page.body.includes('：')&&<small>用「标签：内容」设置栏标题。</small>}
          {!page.canvas&&<div className="draft-row">音视频
            <InputFile label="插入音视频" accept=".mp4,.mp3" onPick={files=>void run(async()=>{
              const pic=await readClip(files[0])
              const clip='assets/'+await assetId(pic)+(pic.data.startsWith('data:video/')?'.mp4':'.mp3')
              if(current.current.draft!==draft)throw Error('项目已变化，请重新选择')
              const next=prune({...changePage(draft,page,[{...page,clip}]),assets:{...draft.assets,[clip]:pic}})
              if(Object.values(next.assets??{}).reduce((total,item)=>total+item.data.length,0)>35e6)throw Error('素材合计过大')
              edit(next)
            },'读取音视频')}/>
            {page.clip&&<button onClick={()=>update({clip:undefined})}>移除 {page.clip.slice(-3).toUpperCase()}</button>}
          </div>}
          <label className="draft-inline page-source" title="图号、文献或 DOI">来源<input maxLength={500} placeholder="添加来源" value={page.source} onChange={e=>update({source:e.target.value})}/></label>
          {!page.canvas&&page.layout!=='figure'&&page.layout!=='course'&&<button aria-label="拆成两页并预览" disabled={lines(page).length<2 || draft.pages.length>=maxPages}
            onClick={()=>propose(splitPage(page),'拆分预览','讲稿保留在第一页。')}>预览拆页</button>}
          </>}
        </>:tab==='review'?<>
          {original&&<small title={new Date(original.date).toLocaleString()}>试讲于 {compactDate(original.date)}</small>}
          {trialPage&&<section className="trial-advice" aria-label="本页试讲建议">
            <small>{trialSummary(trialPage)}</small>
            {trialPage.plannedSeconds===undefined&&<small>未找到试讲版本，无法核对当时的计划。</small>}
            {report?.interrupted&&<small>试讲中断，记录可能不完整。</small>}
            {trial?.issues.filter(item=>item.page===idx+1).map(item=><p key={item.code}>{item.message}</p>)}
          </section>}
          {!speech.length&&<div className="draft-empty-state" role="status">
            <strong>{report?.studio?.project===p.id?'本页暂无发言':session&&!binding.linked?'关联对话后可记录试讲反馈':'尚未试讲'}</strong>
            {(!session||binding.linked)&&<button disabled={lockedTools} onClick={()=>void run(play,'准备试讲')}><Icon name="play"/>开始试讲</button>}
          </div>}
          {speech.map(l=><div className="draft-feedback" key={l.id}>
            <small>{stamp(l.begin)}{l.page!==idx+1&&' · 原第 '+l.page+' 页'}</small>
            <p>{l.text}</p>
            {l.question&&<strong>{l.question}</strong>}
            {l.checks?.filter(c=>c.status!=='supports').map(c=>
              <p key={c.index}>待核查 · {c.reason}</p>)}
            <button disabled={page.notes.length+l.text.length+1>16000} onClick={()=>propose([{...page,notes:[page.notes,l.text].filter(Boolean).join('\n')}],'加入讲稿')}>加入讲稿</button>
          </div>)}
          {checks.map((c,i)=><div className="draft-feedback" key={i}>
            <strong>引文支持</strong><p>{c.text}</p><small>{c.evidence}</small>
            <button onClick={()=>propose([{...page,body:c.text,layout:'points'}],'替换正文',c.evidence)}>替换正文</button>
          </div>)}
        </>:<>
          <div className="draft-row draft-history"><strong>版本 · {p.versions.length}</strong><Tool label="存为版本" icon="add" onClick={()=>change(checkpoint(p,'手动保存'),false)}/></div>
          <VersionHistory versions={p.versions} draft={draft} compare={(v,number)=>{
            const n=Math.max(0,v.deck.pages.findIndex(s=>s.id===page.id))
            preview({deck:v.deck,reason:'恢复版本 V'+number,index:n,count:1,
              detail:'恢复整份草稿，当前版本会保留。'+(v.deck.pages[n].id!==page.id?'此版本没有当前页，以首页对照。':'')+'\n相对当前稿：'+changes(draft,v.deck).details.join('；')})
          }}/>
        </>}
      </div>
    </fieldset>}
    <div className="coach-feedback-anchor">
      <Feedback {...feedbackProps} progress={feedbackProps.progress||exporting} result={confirmation?.applied?undefined:confirmation?.text}
        error={(!conflict&&saveError)||exportError||feedbackProps.error}
        dismiss={()=>{fail('');setExportError('');feedbackProps.dismiss()}}
        retry={!conflict&&saveError&&saveStatus==='未保存'?()=>void run(()=>flush(p),'重试保存'):undefined}/>
    </div>
    {folderName&&<div className="draft-source" aria-label="源稿目录" data-attention={!!(incoming||syncError)}>
      <span role="status" title={sourceDiff?.details.join('；')||[folderName,branch].filter(Boolean).join(' · ')}><Icon name={incoming||syncError?'warning':pendingSave?'reflow':'check'} size={14}/>{incoming?(!directory.current?'源稿有更新':directory.current.deck!==draft?'存在同步冲突':'源稿已删除页面'):syncError?'本机保存失败 · '+syncError:pendingSave?saveStatus:managed?'本地已保存':'源稿已同步'}{sourceDiff&&' · '+sourceDiff.summary}</span>
      {!incoming&&!syncError&&cloud.button}
      {managed&&!incoming&&<button title={copied?'已复制':'复制路径'} aria-label={copied?'已复制':'复制路径'} onClick={()=>void run(async()=>{await navigator.clipboard.writeText(folderName);markCopied(true)})}><Icon name={copied?'check':'copy'}/></button>}
      {incoming?<button disabled={busy||pendingSave||!!proposal} onClick={()=>void run(async()=>{
        const latest=await openDirectory(incoming.root,incoming,true)
        if(latest!==incoming||current.current!==p){reviewDirectory(latest);throw Error('内容再次变化，请核对后确认')}
        adopt(latest)
      })} title="将本地稿存为版本，再采用源稿内容">采用源稿</button>:syncError&&<button disabled={busy||pendingSave} onClick={()=>void run(retry)}>重试</button>}
      <button className="draft-disconnect" disabled={busy||pendingSave} onClick={disconnect} title="保留本地稿，停止源稿同步">{incoming?'保留本地并断开':'断开源稿'}</button>
    </div>}
    {delivery==='reading'&&<ReadingEdition projectId={p.id} deck={draft} active={idx+1} close={()=>setDelivery(undefined)} output={readingOutput}/>}
    {delivery==='check'&&<DeliveryCheck draft={draft} output={output} close={()=>setDelivery(undefined)} jump={(n,element)=>{
      setDelivery(undefined);go(draft.pages[n-1].id)
      if(element)inspectLayer({page:draft.pages[n-1].id,object:element})
    }}/>}
    {!delivery&&exportReview&&<ExportReview {...exportReview} copy={()=>{closeReport();void output('impress').catch(()=>{})}} close={closeReport} jump={n=>{closeReport();go(draft.pages[n-1].id)}}/>}
    {source&&<LinkedSource source={source} remember={value=>void save(markdownKey(p.id),value).catch(()=>state.fail('无法更新 Markdown 关联'))} draft={draft} blocked={busy||!!proposal||pendingSave||current.current!==p}
      detach={detach} apply={(next,manual,followId)=>{
        const prior=manual?checkpoint(current.current,'外部更新前'):current.current
        change({...prior,draft:next})
        followEdit(next,session?followId:undefined)
      }}/>}
  </div>
}
