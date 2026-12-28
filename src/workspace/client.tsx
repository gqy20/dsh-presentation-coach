import {pageOrder,compatibility} from './navigation'
import type {StepInfo} from '../studio/preview-animations'
import {legacyPptMessage} from './capabilities'
import {hostCapabilities} from './host-capabilities'
import {usePlayback} from './usePlayback'
import {useCloudSync} from './CloudPanel'
import {archive,settings as archiveSettings,syncRecords,decision} from './archive'
import {discoverProjects} from '../studio/managed'
import {beginReport,recorder,reportAudio,reportFile} from './recordings'
import { useEffect, useMemo, useRef, useState } from 'react'
import {Splitter} from './Splitter'
import {
  Button, IconChevronLeftOutlineMedium, IconChevronRightOutlineMedium, IconClockOutlineRegular,
  IconFolderOpenOutlineRegular, IconMicrophoneOutlineRegular, IconSettingsOutlineRegular,
  IconPlayOutlineRegular, IconStopFillRegular, IconPinOutlineRegular, IconPinFillRegular, SegmentedTabs,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { api, listen } from './transport'
import { read, save, stamp, type Line, type Report } from './storage'
import { checkReport, reportFormat } from './formats'
import { Slide, draftSlides, openPdf, openSavedDeck, type SlideDocument } from './slides'
import { Feedback, useSessionWork } from './progress'
import { Icon } from '../studio/Tools'
import { Home, Timer, Hints } from './Home'
import { Studio } from '../studio/Studio'
import {restoreAuto,storeAuto} from '../studio/link-state'
import { fromText } from '../studio/actions'
import type { Binding, Deck } from '../studio/model'
import { numbers, uid } from '../studio/model'
import { Review } from './review'
import { CoachSettings, type SettingsPage } from './settings'
import type { ProjectControls } from './settings-panels'
import { defaultRule, type DefinitionId } from './definitions'
import { liveContext, linkReplies, questionStatus, onCaption, onQuestion } from './hooks'
import { recordEvent, RunTrace } from './trace'
import { sourceList, snapshot, verifySnapshot, type Snapshot } from './snapshot'
import { Findings, verdict } from './findings'
import type { Activity } from './agent'


async function extract(pdf: PDFDocumentProxy, limit=5000) {
  const pages: string[] = []
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent()
    pages.push(content.items.map(item => 'str' in item ? item.str : '').join(' ').slice(0, limit))
  }
  return pages
}
const questionTabs = [
  { value: 'quote', label: '原话', id: 'coach-quote-tab', panelId: 'coach-quote' },
  { value: 'research', label: '研读', id: 'coach-research-tab', panelId: 'coach-research' },
  { value: 'trace', label: '过程', id: 'coach-trace-tab', panelId: 'coach-trace' },
] as const

type PageNotesProps = {
  lines: Line[]
  all: Line[]
  decide:(line:Line)=>void
  page: number
  researching: ReadonlySet<string>
  flip: (page: number) => void
  replay?: (line: Line) => void
  revise?: (line: Line) => void
  traceOpen: boolean
  setTraceOpen: (open: boolean) => void
  openDefinition: (id: DefinitionId) => void
}

function PageNotes({ lines, all, decide, jump, initial, page, researching, flip, replay, revise, fixed, togglePin, traceOpen, setTraceOpen, openDefinition }: PageNotesProps & {initial?:string; jump:(line:Line)=>void; fixed: boolean; togglePin: () => void}) {
  const [selectedId, setSelectedId] = useState<string|undefined>(initial)
  const [tab, setTab] = useState<'quote' | 'research'>('quote')
  const questions = lines.filter(l => l.question)
  const line = questions.find(q => q.id === selectedId) ?? questions.at(-1)
  useEffect(()=>{if(line&&selectedId!==line.id)setSelectedId(line.id)},[line?.id,selectedId])
  const quote=(item:Line)=>revise&&<button className="citation" title="引用到 DSH 对话改稿" aria-label={'引用改稿 '+stamp(item.begin)} onClick={()=>revise(item)}><Icon name="link"/></button>
  const index = line ? questions.indexOf(line) : -1
  const tracked=all.filter(l=>l.question && l.snapshot)
  const unresolved=tracked.filter(item=>!item.resolved).length
  const otherSpeech = lines.filter(l => !l.question)
  const time = (l: Line) => <button className="citation timestamp" disabled={!replay}
    aria-label={'回听 ' + stamp(l.begin)} title={replay ? '从这句话开始回听' : '此记录没有可用录音'}
    onClick={() => replay?.(l)}>{replay && <IconPlayOutlineRegular size={13}/>}{stamp(l.begin)}</button>
  const researchState = line?.result && !line.checks ? 'legacy' : line?.error ? 'failed'
    : line?.result ? (line.evidence?.length ? (line.checks?.some(c=>c.status!=='supports') ? 'mixed' : 'ready') : 'insufficient')
    : line && researching.has(line.id) ? 'pending' : 'idle'
  const researchDescription = {
    mixed:'部分论断未通过核查', legacy:'旧版记录，未经逐条核查', ready:'研读完成', insufficient:'证据不足', pending:'研读中', failed:'研读失败', idle:'无研读结果',
  }[researchState]
  return <aside aria-label="逐页讲解">
    <header className="question-head">
      <div className="question-origin"><h2>{line ? '现场追问' : '试讲记录'}</h2>
        <span className="meta">第 {page} 页</span>{line && <><span aria-hidden="true">·</span>{time(line)}{quote(line)}</>}
      </div>
      {questions.length > 1 && <div className="question-nav">
        <Button size="sm" aria-label="上一条追问" disabled={index === 0} icon={<IconChevronLeftOutlineMedium/>} onClick={() => setSelectedId(questions[index-1].id)}/>
        <small aria-live="polite">{index+1} / {questions.length}</small>
        <Button size="sm" aria-label="下一条追问" disabled={index === questions.length-1} icon={<IconChevronRightOutlineMedium/>} onClick={() => setSelectedId(questions[index+1].id)}/>
      </div>}
      {tracked.length>0 && <label className="question-list">
        {unresolved?'待确认 '+unresolved:'本场追问'}
        <select aria-label="本场追问" value="" onChange={event=>{
          const q=tracked.find(item=>item.id===event.currentTarget.value)
          if(q) {setSelectedId(q.id);jump(q)}
        }}>
          <option disabled value="">本场追问</option>
          {tracked.map(q=><option key={q.id} value={q.id}>{questionStatus(q)} · 第 {q.page} 页 · {q.question}</option>)}
        </select>
      </label>}
      {(fixed || lines.length > 0) && <Button size="sm" className="pin" aria-pressed={fixed} aria-label={fixed ? '跟随当前页' : '固定'} title={fixed ? '恢复跟随当前页' : '固定此页'}
        icon={fixed ? <IconPinFillRegular/> : <IconPinOutlineRegular/>}
        onClick={() => { if (!fixed && line) setSelectedId(line.id); togglePin() }}/>}
    </header>
    <article>
      {line && <strong key={line.id}>{line.question}</strong>}
      {line?.snapshot && <div className="followup">
        <span className="meta">{questionStatus(line)}</span>
        <button className="citation" onClick={()=>decide(line)}>{line.resolved?'重新打开':'确认解决'}</button>
        {line.replies?.map(reply=>{
          const spoken=all.find(l=>l.id===reply.lineId)
          return <div key={reply.lineId}>
          <button className="citation" onClick={()=>flip(reply.page)}>第 {reply.page} 页</button>
          {spoken && time(spoken)} {reply.quote}
        </div>})}
      </div>}
      <SegmentedTabs label="追问内容" size="sm" className="question-tabs"
        items={[questionTabs[0], {...questionTabs[1], label:<span className={'research-label ' + researchState} title={researchDescription}>
          {researchState === 'pending' && <i className="spinner" aria-hidden="true"/>}
          {(researchState === 'failed' || researchState === 'insufficient' || researchState === 'mixed') && <span aria-hidden="true">!</span>}
          研读</span>}, questionTabs[2]]} value={traceOpen ? 'trace' : tab} onChange={next => {
            setTraceOpen(next === 'trace')
            if (next !== 'trace') { setSelectedId(line?.id??""); setTab(next) }
          }}/>
      <section id="coach-trace" role="tabpanel" aria-labelledby="coach-trace-tab" hidden={!traceOpen} tabIndex={0}>
        {traceOpen && <RunTrace lines={lines} openDefinition={openDefinition} replay={replay}/>}
      </section>
      <section id="coach-quote" role="tabpanel"
        aria-labelledby="coach-quote-tab" hidden={traceOpen || tab !== 'quote'} tabIndex={0}>
        {!lines.length && <p className="muted">暂无发言</p>}
        {line && <blockquote>{line.text}</blockquote>}
        <span className="sr-only" role="status">{researchDescription}</span>
        {!!otherSpeech.length && <section className="page-speech" aria-label="本页发言">
          {line && <h3>其他发言</h3>}
          {otherSpeech.map(l => <div key={l.id}><span>{time(l)}{quote(l)}</span><p>{l.text}{l.error&&<small className="analysis-error">{l.error}</small>}</p></div>)}
        </section>}
      </section>
      <section id="coach-research" role="tabpanel" aria-labelledby="coach-research-tab" hidden={traceOpen || tab !== 'research'} tabIndex={0}>
        {line?.error ? <p className="analysis-error">{line.error}</p> : line?.result ? <>
          <Findings line={line} flip={flip}/>
        </> : <p className="muted" role="status">{researchState === 'pending' ? '研读中' : '暂无研读'}</p>}
      </section>
    </article>
  </aside>
}

function QuestionPanel(props: PageNotesProps) {
  const [fixedPage, setFixedPage] = useState<number>()
  const [target,setTarget]=useState<Line>()
  const page = fixedPage ?? props.page
  return <PageNotes key={page+'-'+(target?.id??'')} initial={target?.page===page?target.id:undefined}
    jump={q=>{setTarget(q); setFixedPage(q.page);props.setTraceOpen(false)}} {...props} page={page} lines={props.lines.filter(l => l.page === page)}
    fixed={fixedPage !== undefined} togglePin={() => {setTarget(undefined);setFixedPage(fixedPage === undefined ? page : undefined)}}/>
}

export function App({session}:{session?:import('../studio/Conversation').Session}) {
  const conversation=session?.sessionId
  const [apply,setApply]=useState<{conversation?:string;token?:string}>(()=>({conversation,token:restoreAuto(conversation)}))
  if(apply.conversation!==conversation)setApply({conversation,token:restoreAuto(conversation)})
  const autoApply=apply.token
  function onAuto(value:boolean){
    const token=value?uid():undefined
    storeAuto(conversation,token)
    setApply({conversation,token})
  }
  useEffect(()=>{if(apply.conversation===conversation)storeAuto(conversation,autoApply)},[conversation,autoApply])
  const [feedbackEnabled,setFeedbackEnabled]=useState(true)
  const [projectId,chooseProject]=useState<string>()
  const [renameId,rename]=useState<string>()
  const [reviewId,chooseReview]=useState<string>()
  const [pane, setPane] = useState<'settings' | 'history' | 'studio' | null>(session?'studio':null)
  const [studio,setStudio]=useState<Binding>()
  const [revisionLine,setRevisionLine]=useState<string>()
  const [focusedMode,setFocusedMode]=useState(false)
  const [traceOpen,setTraceOpen] = useState(false)
  const [pdf,setPdf] = useState<SlideDocument>(), [page,setPage] = useState(1)
  const [texts,setTexts] = useState<string[]>([]), [title,setTitle] = useState('')
  const [sample,setSample] = useState<File>(), [material,setMaterial] = useState<string[]>([]), [materialName,setMaterialName] = useState('')
  const materialRequest = useRef(0)
  const materialFile=useRef<File|undefined>(undefined), original=useRef<File|undefined>(undefined)
  const [materialError,setMaterialError] = useState('')
  const [readingMaterial,setReadingMaterial] = useState(false)
  const [rules,setRules] = useState(defaultRule)
  const rulesTouched = useRef(false)
  useEffect(() => {
    let mounted = true
    void (async () => {
      const saved = await read<string>('followup-rule')
      if (saved !== undefined) {
        if (mounted && !rulesTouched.current) setRules(saved)
        return
      }
      const response = await fetch('/dsh-presentation-coach/rules')
      if (!response.ok) return
      const {rules} = await response.json()
      const prior = rules.find((rule: {key: string; edited?: boolean}) => rule.key === 'askScope' && rule.edited)
      if (mounted && !rulesTouched.current && prior) setRules(prior.value)
    })().catch(warn)
    return () => { mounted = false }
  }, [])
  const [definition,setDefinition] = useState<SettingsPage>(null)
  const [editingSettings,showSettings]=useState(false)
  const opener=useRef<HTMLElement|null>(null)
  function openSettingsPage(section:SettingsPage){
    opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null
    setDefinition(section)
    if(pane==='studio')showSettings(true)
    else setPane('settings')
  }
  useEffect(()=>{
    if(editingSettings||pane==='settings'||!opener.current)return
    const target=opener.current
    opener.current=null
    if(target.isConnected&&document.activeElement===document.body)target.focus({preventScroll:true})
  },[editingSettings,pane])
  const [prepared,prepare]=useState<{id:string;reference?:File;sample?:File}>()
  const [status,setStatus] = useState('选择课件'), [busy,setBusy] = useState(false), [jobs,setJobs] = useState(0)
  const [partial,setPartial] = useState(''), [lines,setLines] = useState<Line[]>([]), [error,setError] = useState('')
  const [history,setHistory] = useState<{id:string;title:string;date?:number}[]>([]), [audioUrl,setAudioUrl] = useState('')
  const player = useRef<HTMLAudioElement>(null), currentPage = useRef(1), started = useRef(0)
  const report = useRef<Report | undefined>(undefined), stop = useRef<(() => Promise<void>) | undefined>(undefined), deckFile = useRef<File | undefined>(undefined)
  const liveRecording = useRef<(() => Promise<Blob>) | undefined>(undefined)
  const {playing,setPlaying,playback,setPlayback,following,syncReplay,replay}=usePlayback({
    player,started,liveRecording,audioUrl,pdf,lines,busy,pane:!!pane,flip,warn
  })
  useEffect(()=>setFocusedMode(false),[pdf])
  const researching = useRef(new Set<string>())
  const pending = useRef<Promise<void>>(Promise.resolve())
  const [canStop, setCanStop] = useState(false)
  const [loading,setLoading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const caption = useRef<HTMLParagraphElement>(null)
  const captionText = playback?.text || partial || lines.at(-1)?.text
  const followCaption=useRef(true)
  useEffect(() => {
    const node = caption.current
    if (!busy || !node) return
    const follow = () => { if(followCaption.current)node.scrollTop = node.scrollHeight }
    follow()
    const observer = new ResizeObserver(follow)
    observer.observe(node)
    return () => observer.disconnect()
  }, [captionText, busy])
  const opening = useRef(false)
  const [notes,setNotes] = useState<string[]>()
  const locked = busy || jobs > 0 || loading
  const operation=loading?'正在准备课件':readingMaterial?'正在读取文献':''
  useSessionWork(session,'talk',operation||(busy?'试讲录音中':jobs?'正在分析发言与核查引文':''))
  function warn(e:unknown){setError(e instanceof Error?e.message:String(e))}
  useCloudSync(locked||pane==='settings'||editingSettings,setError)
  useEffect(()=>{
    const refreshRules=()=>{void read<string>('followup-rule').then(value=>setRules(value??defaultRule)).catch(warn)}
    window.addEventListener('coach-rules-downloaded',refreshRules)
    return ()=>window.removeEventListener('coach-rules-downloaded',refreshRules)
  },[])
  const finished=useRef<string|undefined>(undefined)
  useEffect(()=>{
    const reload=()=>{void read<typeof history>('reports').then(h=>setHistory(h??[])).catch(warn)}
    reload()
    window.addEventListener('coach-records-changed',reload)
    return ()=>window.removeEventListener('coach-records-changed',reload)
  },[])
  useEffect(()=>{
    if(locked)return
    const id=finished.current
    if(id){
      const entry=history.find(item=>item.id===id)
      if(entry){
        finished.current=undefined
        void archiveSettings().then(opts=>archive(entry,opts.enabled,opts.audio)).catch(warn)
      }
    }
  },[locked,history])
  useEffect(()=>{
    if(locked)return
    let running=false
    const scan=async()=>{
      if(running||document.hidden)return
      running=true
      try{
        const {blocked}=await discoverProjects()
        if(blocked)warn(Error(blocked+' 个项目未关联，请检查重复 ID 或未同步的素材'))
        const {failed}=await syncRecords()
        if(failed)warn(Error(failed+' 项试讲材料尚未完整同步，请稍后重新扫描'))
        const active=report.current
        if(active&&!active.interrupted){
          const next=await read<Report>(active.id)
          if(next&&report.current===active&&!started.current){
            for(const line of active.lines)line.resolved=next.lines.find(l=>l.id===line.id)?.resolved
            setLines([...active.lines])
          }
        }
      }catch(e){warn(e)}
      finally{running=false}
    }
    void scan()
    window.addEventListener('focus',scan)
    return ()=>window.removeEventListener('focus',scan)
  },[locked])
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl) }, [audioUrl])
  useEffect(() => () => { void pdf?.destroy() }, [pdf])
  async function loadDeck(file: File, displayTitle = file.name, savedNotes?: string[], draft?:Deck) {
    let slides = file
    let speakerNotes = savedNotes
    const format = file.name.split('.').at(-1)?.toLowerCase()
    const office = ['ppt', 'pptx', 'pptm', 'ppsx'].includes(format ?? '')
    const native=office&&(await hostCapabilities()).office
    if(format==='ppt'&&!native)throw Error(legacyPptMessage)
    let animated:SlideDocument|undefined
    if(native&&format!=='ppt'){
      try{
        const candidate=await openSavedDeck(file)
        if('model' in candidate&&candidate.model.slides.some(s=>s.animations?.length||s.hidden||s.partialMotion))animated=candidate
        else candidate.destroy()
      }catch{/* Fall back to the desktop converter for unsupported packages. */}
    }
    if (native&&!animated) {
      try {
        const converted = await api('import?format=' + format, await file.arrayBuffer())
        const bytes = Uint8Array.from(atob(converted.pdf), c => c.charCodeAt(0))
        slides = new File([bytes], file.name + '.pdf', {type:'application/pdf'})
        speakerNotes = converted.notes
      } catch (error) {
        if (format === 'ppt') throw error
        // Open XML presentations can also be displayed without desktop PowerPoint.
      }
    } else if (!office&&format !== 'pdf' && !(draft || (savedNotes && file.name.endsWith('.studio.json')))) throw new Error('请选择演示文稿或 PDF')
    const doc = draft?draftSlides(draft):animated??await openSavedDeck(slides)
    try {
      const first=pageOrder(doc).first
      if(!first)throw Error('课件没有可放映的页面，请先取消至少一页的隐藏状态')
      if ('draft' in doc) speakerNotes=doc.draft.pages.map(p=>p.notes)
      if ('model' in doc) speakerNotes = doc.model.slides.map(slide => slide.notes.join('\n'))
      if (speakerNotes && speakerNotes.length !== doc.numPages) throw new Error('放映页与讲者备注页数不一致')
      const sections='draft' in doc?numbers(doc.draft):[]
      const pages = 'draft' in doc ? doc.draft.pages.map((p,i)=>
        [sections[i],p.title,p.body,p.source].join(' ').slice(0,5000)) : 'model' in doc ? doc.model.slides.map(slide => slide.shapes.flatMap(shape =>
        shape.kind === 'text' ? shape.paragraphs.map(p => p.runs.map(r => r.text).join('')) : []
      ).join(' ').slice(0, 5000)) : await extract(doc)
      deckFile.current = slides
      ++materialRequest.current
      setMaterialError(''); setReadingMaterial(false); setMaterial([]); materialFile.current=undefined; original.current=file; setMaterialName(''); setSample(undefined)
      setStudio(undefined)
      setTexts(pages); setNotes(speakerNotes); setPdf(doc); setTitle(displayTitle)
      positions.current.clear();visible.current={page:0,text:''};currentPage.current=first;setPage(first);setStatus('课件就绪')
    } catch (err) { await doc.destroy(); throw err }
  }
  async function openTask(task: () => Promise<void>) {
    if (opening.current || locked) return
    opening.current = true
    setLoading(true); setError('')
    try { await task() } catch (err) { warn(err) }
    finally { opening.current = false; setLoading(false) }
  }
  function refresh(r: Report) {
    if (report.current === r) setLines(r.lines.map(l => ({...l})))
    void save(r.id, structuredClone(r)).catch(warn)
  }
  const slide=useRef<HTMLDivElement>(null)
  const advance=useRef<(()=>boolean)|null>(null)
  const visible=useRef({page:0,text:''})
  const positions=useRef(new Map<number,number>())
  const [revision,resetSteps]=useState(0)
  const [step,setStep]=useState<StepInfo>({current:0,total:0,next:'',playing:false})
  const order=useMemo(()=>pageOrder(pdf??undefined),[pdf])
  const notice=useMemo(()=>pdf?compatibility(pdf):'',[pdf])
  const prev=order.previous(page),nextPage=order.next(page)
  const ordinal=order.main.indexOf(page)+1
  const rehearsal=useMemo(()=>{
    const animations=pdf&&'draft' in pdf?pdf.draft.pages[page-1]?.animations:pdf&&'model' in pdf?pdf.model.slides[page-1]?.animations:undefined
    if(!animations?.length||playing||playback!==undefined&&!busy)return
    return {token:busy?-revision-1:revision,animations,manual:advance,
      resume:{from:positions.current.get(page)??0,report(info:StepInfo){
        positions.current.set(page,info.current)
        setStep(info)
      }},onVisible(text:string){
      visible.current={page,text}
      const history=report.current?.reveals?.[page]
      if(started.current&&history&&currentPage.current===page&&history.at(-1)?.text!==text)
        history.push({at:performance.now()-started.current,text})
    }}
  },[pdf,page,playing,playback!==undefined,busy,revision])
  function restore(n:number){
    positions.current.set(page,n)
    resetSteps(v=>v+1)
    slide.current?.focus({preventScroll:true})
  }
  function progress(){
    if(rehearsal){
      if(!advance.current)return
      if(advance.current()){slide.current?.focus({preventScroll:true});return}
    }
    if(nextPage)jumpToSlide(nextPage)
  }
  function back(){
    const current=positions.current.get(page)??0
    if(rehearsal&&current>0)restore(current-1)
    else if(prev)jumpToSlide(prev)
  }
  function flip(n: number,fromReplay=false) {
    if (!pdf || !Number.isInteger(n) || n < 1 || n > pdf.numPages) return
    if(!fromReplay){following.current=false;setPlayback(undefined)}
    if(n===currentPage.current)return
    setPage(n); currentPage.current = n
    if (started.current && report.current) { report.current.visits.push({page:n, at:performance.now()-started.current}); refresh(report.current) }
  }
  function jumpToSlide(number:number){
    flip(number)
    slide.current?.focus({preventScroll:true})
  }
  async function research(r: Report, line: Line) {
    researching.current.add(line.id)
    setJobs(n => n+1)
    try {
      const sources=sourceList(texts,material,/\.pdf$/i.test(materialName))
      recordEvent(line, 'hook', '追问触发研读', `本次研读输入了 ${texts.length} 页课件和 ${sources.length-texts.length} 段补充材料。`, 'hooks')
      refresh(r)
      const data = await api('research', { question: line.question, quote: line.text, page: line.page, rules,
        discussion: r.lines.slice(0,r.lines.indexOf(line)+1).map(l => ({page:l.page, speech:l.text, question:l.question})).slice(-50),
        sources, reference:materialName })
      if(!Array.isArray(data.checks)) throw Error('宿主未返回逐条核查记录，请重新加载插件。')
      line.result = data.answer
      line.evidence = data.evidence
      line.sourceName = materialName
      line.checks = data.checks
      line.research={session:data.sessionId,selection:data.selection,reviewer:data.reviewer,activity:data.activity}
      recordEvent(line,'result','研读与独立核查',data.selection.provider+' / '+data.selection.model+' · 复核 '+data.reviewer+(data.sessionId?' · '+data.sessionId:''),'research')
      for(const item of data.activity as Activity[]){
        const name = item.action==='search'?'检索材料':item.action==='read'?'读取原文':'提交论断'
        recordEvent(line,'hook',name,[item.query,item.ids.join('、')].filter(Boolean).join(' · ')||name,'hooks')
        line.trace!.at(-1)!.at=item.at
      }
      for(const check of line.checks??[]){
        recordEvent(line,check.status==='supports'?'check':'warning','论断 '+(check.index+1)+' · '+verdict[check.status],
          [check.reason,...check.evidence.map(e=>e.id+' · '+e.quote)].join('\n'),'evidence')
      }
      if(!line.checks?.length) recordEvent(line,'warning','证据不足','未提交可核查的论断。','evidence')
    } catch (e) { line.error = '研读失败：' + (e as Error).message; recordEvent(line, 'warning', '研读失败', line.error) }
    finally { researching.current.delete(line.id); refresh(r); setJobs(n=>n-1) }
  }
  function finalLine(r: Report, ev: { text: string; begin: number; end: number }) {
    const visits = r.visits.filter(v => v.at <= ev.begin + 1)
    const page = visits.at(-1)?.page ?? r.visits[0].page
    const line: Line = { ...ev, id: crypto.randomUUID(), page, rules, snapshot:r.snapshot }
    recordEvent(line, 'hook', '字幕定稿', '原话：' + ev.text, 'hooks')
    if(r.studio)recordEvent(line,'hook','关联制作版本','第 '+page+' 页 · 片号 '+r.studio.pages[page-1]+' · 版本 '+r.studio.version,'hooks')
    r.lines.push(line); refresh(r)
    setJobs(n=>n+1)
    pending.current = pending.current.then(async () => {
      try {
        const context=liveContext(r,line,texts)
        line.seen=context.seenPages.map(p=>p.page)
        recordEvent(line,'rule','现场分析取材','已展示页：'+line.seen.join('、')+'。此前 '+context.spoken.length+' 句发言。','session',rules)
        refresh(r)
        const q = await api('question',{rules,...context})
        line.model=q.model
        for(const prior of linkReplies(r,line,q.updates)){
          const reply=prior.replies!.at(-1)!
          recordEvent(prior,'result',questionStatus(prior),'第 '+line.page+' 页 · '+stamp(line.begin)+' · '+reply.quote,'hooks')
          recordEvent(line,'hook','关联此前追问','第 '+prior.page+' 页 · '+prior.question,'hooks')
        }
        if(context.previousQuestions.includes(q.question)) q.question=''
        recordEvent(line, 'result', q.question ? '生成现场追问' : '本句无需追问', q.question || '现场分析返回空问题，本句保留在原话中。', 'question')
        line.question = q.question || undefined
        refresh(r)
        onQuestion(q.question, () => { void research(r,line) })
      } catch(e) { line.error='现场分析失败：'+(e as Error).message; recordEvent(line, 'warning', '现场分析失败', line.error); refresh(r) }
      finally { setJobs(n=>n-1) }
    })
  }
  async function begin(file?: File) {
    if (!pdf || !deckFile.current || locked || readingMaterial) return
    player.current?.pause();following.current=false;setPlayback(undefined);setPlaying(false)
    followCaption.current=true
    slide.current?.focus({preventScroll:true})
    positions.current.clear();resetSteps(v=>v+1);setCanStop(false); setBusy(true); setError(''); setPartial(''); setStatus('连接千问实时识别…')

    try {
      if (file&&(await api('speech-status')).source === 'none') {
        setBusy(false); setStatus(''); setDefinition('speech'); setPane('settings'); return
      }
      const r: Report = { id:crypto.randomUUID(), title, studio, lines:[], visits:[{page:currentPage.current,at:0}], format:reportFormat, interrupted:true }
      const motionPages='draft' in pdf?pdf.draft.pages:'model' in pdf?pdf.model.slides:[]
      r.reveals=Object.fromEntries(motionPages.flatMap((p,i)=>p.animations?.length?[[i+1,[]]]:[]))
      const deck = deckFile.current
      const ref=materialFile.current, raw=original.current??deck
      const files=[{kind:'deck',file:deck},...(raw!==deck?[{kind:'original',file:raw}]:[]),...(ref?[{kind:'reference',file:ref}]:[])]
      const frozen=await snapshot(sourceList(texts,material,/\.pdf$/i.test(materialName)),files,rules,studio)
      r.snapshot=frozen.sha256
      const capture=recorder(r.id,warn)
      stop.current = await listen(file,{
        ready:async () => {
          const list=await beginReport(r,files,frozen,notes,file)
          setHistory(list); report.current = r; setLines([]); setAudioUrl(file?URL.createObjectURL(file):''); setPlaying(false)
          if(!file)liveRecording.current=capture.preview
          started.current=performance.now(); r.visits=[{page:currentPage.current,at:0}]
          if(visible.current.page===currentPage.current)r.reveals?.[currentPage.current]?.push({at:0,text:visible.current.text})
          setStatus(file?'样音转写中':'录音中')
        },
        caption:ev=>{ setPartial(ev.final?'':ev.text); onCaption(ev, caption => finalLine(r,caption)) },
        pcm:capture.push,error:warn,
        stopped:async()=>{
          try{
            if(!file){
              const audio=await capture.finish()
              setAudioUrl(URL.createObjectURL(audio))
            }
            r.interrupted=false
            await save(r.id,structuredClone(r))
            finished.current=r.id
            setStatus('转写结束')
          }catch(e){warn(e)}
          finally{liveRecording.current=undefined;started.current=0;stop.current=undefined;setBusy(false)}
        },

      })
      setCanStop(true)
      if (!alive.current) await stop.current()
    } catch(e) {
      started.current=0; setBusy(false); setStatus('启动失败')
      if (e instanceof DOMException && e.name === 'NotAllowedError') setError(/Mac/.test(navigator.platform)?'请在系统设置的「隐私与安全性 → 麦克风」中允许 DSH 使用麦克风，或选择现有音频。':'请允许 DSH 使用麦克风，或在试讲材料里选择音频。')
      else if (e instanceof DOMException && e.name === 'NotFoundError') setError('没有找到麦克风。请连接设备，或在试讲材料里选择音频。')
      else warn(e)
    }
  }
  async function reopen(id: string) {
    const [r,f,a,savedNotes] = await Promise.all([read<Report>(id),reportFile(id,'deck'),reportAudio(id),read<string[]>(id+':notes')])
    if (!r || !f) throw new Error('本地记录不完整')
    checkReport(r)
    const [frozen,raw,ref]=await Promise.all([read<Snapshot>(id+':snapshot'),reportFile(id,'original'),reportFile(id,'reference')])
    if(r.snapshot && (!frozen || frozen.sha256!==r.snapshot || JSON.stringify(r.studio)!==JSON.stringify(frozen.studio) ||
      r.lines.some(l=>l.snapshot!==r.snapshot || l.rules!==frozen.rules) ||
      !(await verifySnapshot(frozen,[
      {kind:'deck',file:f},{kind:'original',file:raw},{kind:'reference',file:ref}
    ])))) throw Error('课件或文献快照不完整，无法按已核验报告打开。可在记录中回听。')
    await loadDeck(f,r.title,savedNotes)
    setStudio(r.studio)
    if(raw) original.current=raw
    if(ref) await loadMaterial(ref)
    setPlaying(false); report.current=r; setLines(r.lines); setAudioUrl(a?URL.createObjectURL(a):'')
    const n=r.lines[0]?.page??r.visits[0].page; setPage(n);currentPage.current=n;setStatus(r.portable?'复盘副本 · 未同步原始核验材料':'回看记录')
  }
  const historyButton = useRef<HTMLButtonElement>(null)
  const pdfInput = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; void stop.current?.() } }, [])
  const selectDeck = (file?: File) => {
    if (!file) return
    void openTask(async () => {
      await loadDeck(file)
      setPlaying(false); report.current = undefined; setLines([]); setAudioUrl(''); setPartial('')
      setPane(null)
    })
  }
  async function loadMaterial(file?: File,showFailure=false) {
    if (!file) return
    const request = ++materialRequest.current
    setMaterialError(''); setReadingMaterial(true)
    let document: PDFDocumentProxy | undefined
    try {
      if (file.name.toLowerCase().endsWith('.pdf')) document = await openPdf(file)
      const text = document ? await extract(document,Number.MAX_SAFE_INTEGER) : [await file.text()]
      if (request === materialRequest.current) { materialFile.current=file; setMaterial(text); setMaterialName(file.name) }
    } catch (err) {
      if (request === materialRequest.current) {
        setMaterialError(err instanceof Error ? err.message : String(err))
        if(showFailure)warn(err)
      }
    } finally {
      if (request === materialRequest.current) setReadingMaterial(false)
      void document?.destroy()
    }
  }
  const deckName = title.replace(/\.(?:ppt[xm]?|ppsx|pdf)$/i, '')
  function leaveReview() {
    setPane(null)
    requestAnimationFrame(() => historyButton.current?.focus())
  }
  function makeSlides(){
    chooseProject(undefined);rename(undefined)
    following.current=false;setPlayback(undefined)
    player.current?.pause(); setPlaying(false);setError('');setPane('studio')
  }
  function settings(project:ProjectControls,id?:string){
    const editing=pane==='studio'
    const files=id&&prepared?.id===id?prepared:undefined
    return <CoachSettings sessionId={conversation} project={project} definition={definition} onDefinition={setDefinition}
      agent={session?{autoApply:!!autoApply,feedback:feedbackEnabled,onApply:onAuto,onFeedback:setFeedbackEnabled}:undefined}
      open={editing?editingSettings:pane==='settings'} onClose={()=>editing?showSettings(false):setPane(null)}
      rules={rules} onRules={value=>{
        rulesTouched.current=true
        setRules(value)
        void save('followup-rule',value).catch(warn)
      }}
      materialName={editing?files?.reference?.name??'':materialName} materialError={editing?'':materialError}
      dismissMaterialError={()=>setMaterialError('')} reading={!editing&&readingMaterial}
      onMaterial={file=>editing&&id?prepare({...files,id,reference:file}):void loadMaterial(file)}
      sample={editing?files?.sample:sample} onSample={file=>editing&&id?prepare({...files,id,sample:file}):setSample(file)}
      locked={locked||editing&&!id} canPlay={!editing&&!!pdf&&!locked&&!readingMaterial}
      onPlay={()=>{setPane(null);void begin(sample)}}/>
  }
  if(pane==='studio')return <Studio settings={settings} settingsOpen={editingSettings} openSettings={section=>openSettingsPage(section??'deck')} projectId={projectId} renameId={renameId} session={session} onClose={()=>{setRevisionLine(undefined);setPane(null)}} initial={page} link={studio}
    revisionLine={revisionLine} clearRevision={()=>setRevisionLine(undefined)}
    autoApply={autoApply} onAuto={onAuto}
    feedbackEnabled={feedbackEnabled}
    report={report.current} current={pdf&&!studio&&texts.length<=100?fromText(deckName,texts,notes):undefined}
    onRehearse={async(draft,link)=>{
      // Preserve the exact native draft for record/reopen, without an Office round trip.
      const file=new File([JSON.stringify(draft)],'slides.studio.json',{type:'application/json'})
      await loadDeck(file,draft.name,undefined,draft)
      if(prepared?.id===link.project){
        setSample(prepared.sample)
        if(prepared.reference)void loadMaterial(prepared.reference,true)
      }
      showSettings(false)
      setStudio(link);setPlaying(false);report.current=undefined;setLines([]);setAudioUrl('');setPartial('')
      setPane(null)
      prepare(undefined)
    }}/>
  return <main className={pane === 'history' ? undefined : 'presenting'}
    onDragOver={event => {
      event.preventDefault()
      if (!locked && !pane && event.dataTransfer.types.includes('Files')) setDragging(true)
    }}
    onDragLeave={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
    }}
    onDrop={event => {
      setDragging(false)
      event.preventDefault()
      if (!locked && !pane) selectDeck(event.dataTransfer.files[0])
    }}>
    <Hints/>
    <Feedback progress={operation} error={error} dismiss={()=>setError('')}/>
    {pane === 'history' && <Review initialId={reviewId} entries={history} currentId={report.current?.id}
      current={pdf ? {linked:!!studio,pdf, lines, audio:audioUrl, snapshot:liveRecording.current} : undefined} locked={locked}
      canStop={canStop} stop={busy ? () => void stop.current?.() : undefined} onReturn={leaveReview}
      conversation={!!session} onRevise={(id,n,lineId)=>void openTask(async()=>{
        if(report.current?.id!==id)await reopen(id)
        currentPage.current=n; setPage(n);setRevisionLine(lineId);makeSlides()
      })}
      onOpen={id => void openTask(async () => { await reopen(id); leaveReview() })}/>}
    {settings({draft:pdf&&'draft' in pdf?pdf.draft:undefined,disabled:locked||readingMaterial,openEditor:studio?()=>{setDefinition('deck');showSettings(true);makeSlides()}:undefined})}
    <div className="presenter" data-focus={focusedMode} data-dragging={dragging} hidden={pane === 'history'}
      onKeyDown={event=>{
        if(focusedMode&&!pane&&event.key==='Escape'&&!event.defaultPrevented&&!event.nativeEvent.isComposing){
          event.stopPropagation();setFocusedMode(false);slide.current?.focus({preventScroll:true})
        }
      }}>
      <header className="toolbar">
        <div className="title">
          {!pdf && <h1 className="coach-brand"><Icon name="play" size={24}/>演讲搭子</h1>}
          {pdf && <><h1 title={title}>{deckName}</h1>
            <Button className="deck-switch" size="sm" aria-label="更换课件" title="更换课件" disabled={locked}
              icon={<IconFolderOpenOutlineRegular/>} onClick={() => pdfInput.current?.click()}></Button></>}
        </div>
        <audio key={report.current?.id ?? 'idle'} ref={player} controls aria-label="原音回听" preload="metadata" src={audioUrl || undefined}
          hidden={!playing} onPlay={() => setPlaying(true)} onEnded={() => {following.current=false;setPlaying(false);setPlayback(undefined)}}
          onTimeUpdate={event=>syncReplay(event.currentTarget.currentTime*1000)} onSeeked={event=>syncReplay(event.currentTarget.currentTime*1000)}/>
        <div className="actions">
          {pdf&&<Button size="sm" aria-label="演讲模式" aria-pressed={focusedMode} title={focusedMode?'退出演讲模式（Esc）':'演讲模式'} icon={<Icon name={focusedMode?'shrink':'expand'}/>}
            onClick={()=>{setFocusedMode(!focusedMode);slide.current?.focus({preventScroll:true})}}/>}
          {pdf&&<Button size="sm" className="studio-switch secondary-action" disabled={locked||readingMaterial} aria-label={studio?'返回制作':'制作 PPT'} icon={<Icon name="edit"/>} onClick={makeSlides}/>}
          <Button size="sm" className="secondary-action" ref={historyButton} icon={<IconClockOutlineRegular/>} aria-label="记录" title="演讲记录"
            onClick={() => { chooseReview(undefined);player.current?.pause();following.current=false;setPlayback(undefined);setPlaying(false);setPane('history') }}/>
          <Button size="sm" className="secondary-action" icon={<IconSettingsOutlineRegular/>} aria-label="设置" title="演讲搭子设置" aria-haspopup="dialog" aria-expanded={pane === 'settings'}
            onClick={() => openSettingsPage(null)}/>
          {busy&&<Timer start={started}/>}
          {pdf && <Button size="sm" className="capture-button" data-active={busy} variant="primary" icon={busy ? <IconStopFillRegular/> : <IconMicrophoneOutlineRegular/>}
            aria-label={busy ? '停止录音' : '开始录音'} title={busy ? '停止录音' : '开始录音'}
            disabled={busy ? !canStop : locked || readingMaterial} onClick={() => busy ? void stop.current?.() : void begin()}>
            {busy ? '停止' : null}
          </Button>}
        </div>
      </header>
      <input ref={pdfInput} type="file" hidden aria-label="选择课件" accept=".ppt,.pptx,.pptm,.ppsx,.pdf"
        disabled={locked} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; selectDeck(file) }}/>
      {!pdf ? <Home history={history} dragging={dragging} loading={loading}
        open={()=>pdfInput.current?.click()} edit={(id,focusName)=>{rename(focusName?id:undefined);chooseProject(id??'choose');setPane('studio')}}
        review={id=>{chooseReview(id);setPane('history')}}/> : <div className="workspace">
        <section className="stage" aria-label="课件与字幕">
          {!!notice&&!focusedMode&&<small className="import-note" role="status">{notice}</small>}
          <div className="slide" ref={slide} tabIndex={0} role="region" aria-label="试讲预览"
            onClick={event=>event.currentTarget.focus({preventScroll:true})}
            onKeyDown={event=>{
              if(pane||event.defaultPrevented||event.nativeEvent.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return
              const action=['ArrowRight','ArrowDown','PageDown',' '].includes(event.key)?progress:
                ['ArrowLeft','ArrowUp','PageUp'].includes(event.key)?back:
                event.key==='Home'?()=>flip(order.first!):event.key==='End'?()=>flip(order.last!):undefined
              if(action){event.preventDefault();event.stopPropagation();if(!event.repeat)action()}
            }}><Slide pdf={pdf} page={page} play={rehearsal}/></div>
          <div className="pagebar">
            <Button size="sm" aria-label="上一页" title="上一页" disabled={!prev}
              icon={<IconChevronLeftOutlineMedium/>} onClick={() => jumpToSlide(prev!)}/>
            <label><input key={page} type="number" aria-label="页码" min="1" max={pdf.numPages} defaultValue={page}
              onFocus={e => e.currentTarget.select()}
              onKeyDown={event=>{
                if(event.nativeEvent.isComposing||!['Enter','Escape'].includes(event.key))return
                event.preventDefault();event.stopPropagation()
                if(event.key==='Escape')event.currentTarget.value=String(page)
                slide.current?.focus({preventScroll:true})
              }}
              onBlur={e => {
                const n = e.currentTarget.valueAsNumber
                if (Number.isInteger(n) && n >= 1 && n <= pdf.numPages && n !== page) flip(n)
                else e.currentTarget.value = String(page)
              }}/> / {pdf.numPages}</label>
            {!!order.hidden&&<small title="顺序播放跳过备用页，输入原页码可直接进入">{ordinal?'正式 '+ordinal+'/'+order.main.length:'当前为备用页'} · 备用 {order.hidden}</small>}
            {!!order.hidden&&<select aria-label="跳转备用页" value="" onChange={e=>{if(e.target.value)jumpToSlide(Number(e.target.value))}}>
              <option value="">备用页</option>
              {order.backup.map(n=><option key={n} value={n}>第 {n} 页</option>)}
            </select>}
            <Button size="sm" aria-label="下一页" title="下一页" disabled={!nextPage}
              icon={<IconChevronRightOutlineMedium/>} onClick={() => jumpToSlide(nextPage!)}/>
          </div>
          {rehearsal&&<div className="motion-nav">
            <Button size="sm" onClick={back} disabled={!step.current&&!prev}>上一步</Button>
            <span aria-live="polite">动画 {step.current}/{step.total} · {step.playing?'播放中':step.next?'下步 '+step.next:nextPage?'下页':'本页结束'}</span>
            <Button size="sm" onClick={progress} disabled={!step.next&&!nextPage}>{step.next?'下一步':'下一页'}</Button>
            <Button size="sm" disabled={!step.current} onClick={()=>restore(0)}>重置</Button>
            <Button size="sm" disabled={!step.total} onClick={()=>restore(step.total)}>展示至末步</Button>
          </div>}
          <div className="stage-footer">
            <div className="subtitle" data-idle={!busy&&!captionText} aria-live="polite">
              <header><h2><Icon name="audio"/>{playback?'回听字幕':'实时字幕'}</h2>
                {busy ? <small className="state capturing">{partial ? '识别中' : status}</small>
                  : jobs>0?<small className="state">分析中</small>:lines.length === 0 && <small className="state">待录音</small>}
              </header>
              {captionText && <p ref={caption} tabIndex={0} onScroll={({currentTarget:node})=>{followCaption.current=node.scrollHeight-node.clientHeight-node.scrollTop<4}}>{captionText}</p>}
            </div>
            {notes?.[page-1]?.trim() && <section className="speaker-notes" aria-label="本页备注">
              <h2><Icon name="file"/>讲稿</h2>
              <div key={page} tabIndex={0} className="note-text">{notes[page-1]}</div>
            </section>}
          </div>
        </section>
        {!focusedMode&&<Splitter area="presenter" label="调整课件与试讲记录宽度"/>}
        <QuestionPanel all={lines} revise={session&&studio&&!locked&&!readingMaterial?line=>{flip(line.page);setRevisionLine(line.id);makeSlides()}:undefined} decide={selected=>{
          const r=report.current, q=r?.lines.find(l=>l.id===selected.id)
          if(!q || !r) return
          q.resolved=!q.resolved
          void decision(r.id,q.id,q.resolved).catch(warn)
          recordEvent(q,'result',q.resolved?'讲者确认解决':'讲者重新打开','人工判断仅改变追问状态，不改变引文核验结果。')
          if(r.interrupted||locked)refresh(r)
          else setLines([...r.lines])
        }} key={report.current?.id ?? 'idle'} lines={lines} page={page} researching={researching.current} flip={jumpToSlide} traceOpen={traceOpen} setTraceOpen={setTraceOpen} openDefinition={openSettingsPage} replay={audioUrl || liveRecording.current ? replay : undefined}/>
      </div>}
    </div>
  </main>
}
