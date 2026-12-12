import { useEffect, useRef, useState } from 'react'
import {
  Button, IconChevronLeftOutlineMedium, IconChevronRightOutlineMedium, IconClockOutlineRegular,
  IconFolderOpenOutlineRegular, IconMicrophoneOutlineRegular, IconSettingsOutlineRegular,
  IconStopFillRegular, IconCheckOutlineRegular, IconPinOutlineRegular, IconPinFillRegular, SegmentedTabs,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { api, listen } from './transport'
import { read, save, stamp, type Line, type Report } from './storage'
import { Slide, openPdf, openSavedDeck, type SlideDocument } from './slides'
import { Review } from './review'
import { CoachSettings } from './settings'
import { defaultRule, type DefinitionId } from './definitions'
import { onCaption, onQuestion } from './hooks'
import { recordEvent, RunTrace } from './trace'
import type { Source } from './evidence'


async function extract(pdf: PDFDocumentProxy) {
  const pages: string[] = []
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent()
    pages.push(content.items.map(item => 'str' in item ? item.str : '').join(' ').slice(0, 5000))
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
  page: number
  researching: ReadonlySet<string>
  flip: (page: number) => void
  replay?: (line: Line) => void
  traceOpen: boolean
  setTraceOpen: (open: boolean) => void
  openDefinition: (id: DefinitionId) => void
}

function PageNotes({ lines, page, researching, flip, replay, fixed, togglePin, traceOpen, setTraceOpen, openDefinition }: PageNotesProps & {fixed: boolean; togglePin: () => void}) {
  const [selectedId, setSelectedId] = useState<string>()
  const [tab, setTab] = useState<'quote' | 'research'>('quote')
  const questions = lines.filter(l => l.question)
  const line = questions.find(q => q.id === selectedId) ?? questions.at(-1)
  const index = line ? questions.indexOf(line) : -1
  const otherSpeech = lines.filter(l => !l.question)
  const time = (l: Line) => <button className="citation timestamp" disabled={!replay}
    aria-label={'回听 ' + stamp(l.begin)} title={replay ? '从这句话开始回听' : '此记录没有可用录音'}
    onClick={() => replay?.(l)}>{stamp(l.begin)}</button>
  const researchState = line?.error ? 'failed' : line?.result ? 'ready' : line && researching.has(line.id) ? 'pending' : 'idle'
  const researchDescription = {ready:'研读完成', pending:'研读中', failed:'研读失败', idle:'无研读结果'}[researchState]
  function selectQuestion(n: number) {
    setSelectedId(questions[n].id)
    setTraceOpen(false)
    setTab('quote')
  }
  return <aside aria-label="逐页讲解">
    <header className="question-head">
      <div className="question-origin"><h2>{line ? '追问' : '讲解'}</h2>
        <span className="meta">第 {page} 页</span>{line && <><span aria-hidden="true">·</span>{time(line)}</>}
      </div>
      {questions.length > 1 && <div className="question-nav">
        <Button size="sm" aria-label="上一条追问" disabled={index === 0} icon={<IconChevronLeftOutlineMedium/>} onClick={() => selectQuestion(index-1)}/>
        <small>{index+1}/{questions.length}</small>
        <Button size="sm" aria-label="下一条追问" disabled={index === questions.length-1} icon={<IconChevronRightOutlineMedium/>} onClick={() => selectQuestion(index+1)}/>
      </div>}
      {(fixed || lines.length > 0) && <Button size="sm" className="pin" aria-pressed={fixed} aria-label={fixed ? '跟随当前页' : '固定'} title={fixed ? '恢复跟随当前页' : '固定此页'}
        icon={fixed ? <IconPinFillRegular/> : <IconPinOutlineRegular/>}
        onClick={() => { if (!fixed && line) setSelectedId(line.id); togglePin() }}/>}
    </header>
    <article>
      {line && <strong>{line.question}</strong>}
      <SegmentedTabs label="追问内容" size="sm" className="question-tabs"
        items={[questionTabs[0], {...questionTabs[1], label:<span className={'research-label ' + researchState} title={researchDescription}>
          {researchState === 'ready' && <IconCheckOutlineRegular size={14}/>}
          {researchState === 'pending' && <i className="spinner" aria-hidden="true"/>}
          {researchState === 'failed' && <span aria-hidden="true">!</span>}
          研读</span>}, questionTabs[2]]} value={traceOpen ? 'trace' : tab} onChange={next => {
            setTraceOpen(next === 'trace')
            if (next !== 'trace') { setSelectedId(line?.id); setTab(next) }
          }}/>
      <section id="coach-trace" role="tabpanel" aria-labelledby="coach-trace-tab" hidden={!traceOpen} tabIndex={0}>
        {traceOpen && <RunTrace lines={lines} openDefinition={openDefinition}/>}
      </section>
      <section id="coach-quote" role="tabpanel"
        aria-labelledby="coach-quote-tab" hidden={traceOpen || tab !== 'quote'} tabIndex={0}>
        {!lines.length && <p className="muted">暂无讲解记录</p>}
        {line && <blockquote>{line.text}</blockquote>}
        <span className="sr-only" role="status">{researchDescription}</span>
        {line?.error && <p role="alert">{line.error}</p>}
      </section>
      <section id="coach-research" role="tabpanel" aria-labelledby="coach-research-tab" hidden={traceOpen || tab !== 'research'} tabIndex={0}>
        {line?.error ? <p role="alert">{line.error}</p> : line?.result ? <>
          <div className="analysis">{line.result.split(/(【P\d+】)/g).map((t,i) => /^【P\d+】$/.test(t)
            ? <button key={i} className="citation" onClick={() => flip(Number(t.slice(2,-1)))}>{t}</button> : t)}</div>
          {!!line.evidence?.length && <section aria-label="引文"><h3>引文</h3>
            {line.evidence.map((e,i) => <blockquote key={i} className="evidence"><small>{e.id.startsWith('P') ? '幻灯片' : line.sourceName} · {e.id}</small><div>{e.quote}</div></blockquote>)}
          </section>}
        </> : <p className="muted" role="status">{researchState === 'pending' ? '研读中…' : '无研读结果'}</p>}
      </section>

    </article>
    {!traceOpen && tab === 'quote' && !!otherSpeech.length && <section className="page-speech" aria-label="本页发言">
      {line && <h3>其他发言</h3>}
      {otherSpeech.map(l => <div key={l.id}>{time(l)}<p>{l.text}</p>{l.error && <p role="alert">{l.error}</p>}</div>)}
    </section>}
  </aside>
}

function QuestionPanel(props: PageNotesProps) {
  const [fixedPage, setFixedPage] = useState<number>()
  const page = fixedPage ?? props.page
  return <PageNotes key={page} {...props} page={page} lines={props.lines.filter(l => l.page === page)}
    fixed={fixedPage !== undefined} togglePin={() => setFixedPage(fixedPage === undefined ? page : undefined)}/>
}

export function App() {
  const [pane, setPane] = useState<'settings' | 'history' | null>(null)
  const [traceOpen,setTraceOpen] = useState(false)
  const [pdf,setPdf] = useState<SlideDocument>(), [page,setPage] = useState(1)
  const [texts,setTexts] = useState<string[]>([]), [title,setTitle] = useState('')
  const [sample,setSample] = useState<File>(), [material,setMaterial] = useState(''), [materialName,setMaterialName] = useState('')
  const materialRequest = useRef(0)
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
  const [definition,setDefinition] = useState<DefinitionId | 'speech' | null>(null)
  const [status,setStatus] = useState('选择课件'), [busy,setBusy] = useState(false), [jobs,setJobs] = useState(0)
  const [partial,setPartial] = useState(''), [lines,setLines] = useState<Line[]>([]), [error,setError] = useState('')
  const [history,setHistory] = useState<{id:string;title:string}[]>([]), [audioUrl,setAudioUrl] = useState('')
  const player = useRef<HTMLAudioElement>(null), currentPage = useRef(1), started = useRef(0)
  const report = useRef<Report | undefined>(undefined), stop = useRef<(() => Promise<void>) | undefined>(undefined), deckFile = useRef<File | undefined>(undefined)
  const liveRecording = useRef<(() => Blob) | undefined>(undefined)
  const previewUrl = useRef<string | undefined>(undefined)
  const [playing, setPlaying] = useState(false)
  useEffect(() => () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = undefined
  }, [audioUrl])
  const researching = useRef(new Set<string>())
  const pending = useRef<Promise<void>>(Promise.resolve())
  const [canStop, setCanStop] = useState(false)
  const [loading,setLoading] = useState(false)
  const opening = useRef(false)
  const [notes,setNotes] = useState<string[]>()
  const locked = busy || jobs > 0 || loading
  const warn = (e: unknown) => setError(e instanceof Error ? e.message : String(e))
  useEffect(() => { void read<typeof history>('reports').then(h => setHistory(h ?? [])).catch(warn) }, [])
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl) }, [audioUrl])
  useEffect(() => () => { void pdf?.destroy() }, [pdf])
  async function loadDeck(file: File, displayTitle = file.name, savedNotes?: string[]) {
    let slides = file
    let speakerNotes = savedNotes
    const format = file.name.split('.').at(-1)?.toLowerCase()
    const office = ['ppt', 'pptx', 'pptm', 'ppsx'].includes(format ?? '')
    if (office) {
      try {
        const converted = await api('import?format=' + format, await file.arrayBuffer())
        const bytes = Uint8Array.from(atob(converted.pdf), c => c.charCodeAt(0))
        slides = new File([bytes], file.name + '.pdf', {type:'application/pdf'})
        speakerNotes = converted.notes
      } catch (error) {
        if (format === 'ppt') throw error
        // Open XML presentations can also be displayed without desktop PowerPoint.
      }
    } else if (format !== 'pdf') throw new Error('请选择演示文稿或 PDF')
    const doc = await openSavedDeck(slides)
    try {
      if ('model' in doc) speakerNotes = doc.model.slides.map(slide => slide.notes.join('\n'))
      if (speakerNotes && speakerNotes.length !== doc.numPages) throw new Error('放映页与讲者备注页数不一致')
      const pages = 'model' in doc ? doc.model.slides.map(slide => slide.shapes.flatMap(shape =>
        shape.kind === 'text' ? shape.paragraphs.map(p => p.runs.map(r => r.text).join('')) : []
      ).join(' ').slice(0, 5000)) : await extract(doc)
      deckFile.current = slides
      ++materialRequest.current
      setMaterialError(''); setReadingMaterial(false); setMaterial(''); setMaterialName(''); setSample(undefined)
      setTexts(pages); setNotes(speakerNotes); setPdf(doc); setTitle(displayTitle)
      currentPage.current = 1; setPage(1); setStatus('课件就绪')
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
  function flip(n: number) {
    if (!pdf || !Number.isInteger(n) || n < 1 || n > pdf.numPages) return
    setPage(n); currentPage.current = n
    if (started.current && report.current) report.current.visits.push({page:n, at:performance.now()-started.current})
  }
  useEffect(() => {
    if (!pdf || pane) return
    const navigate = (event: KeyboardEvent) => {
      const target = event.target
      if (event.defaultPrevented || pane || target instanceof HTMLElement &&
          (target.isContentEditable || target.closest('input, textarea, select, button, [role="tablist"], [role="dialog"]'))) return
      const next = {ArrowLeft: page - 1, ArrowRight: page + 1, PageUp: page - 1, PageDown: page + 1, Home: 1, End: pdf.numPages}[event.key]
      if (next !== undefined) { event.preventDefault(); flip(next) }
    }
    window.addEventListener('keydown', navigate)
    return () => window.removeEventListener('keydown', navigate)
  }, [page, pdf, pane])
  async function research(r: Report, line: Line) {
    researching.current.add(line.id)
    setJobs(n => n+1)
    try {
      const sources: Source[] = texts.map((text,i)=>({id:'P'+(i+1),text}))
      let budget = 100000
      for (const [i,section] of material.split(/\n\s*\n/).entries()) {
        if (budget<=0) break
        if (section.trim()) {
          const text=section.trim().slice(0,budget); sources.push({id:'R'+(i+1),text}); budget-=text.length
        }
      }
      recordEvent(line, 'hook', '追问触发研读', `本次研读输入了 ${texts.length} 页课件和 ${sources.length-texts.length} 段补充材料。`, 'hooks')
      refresh(r)
      const data = await api('research', { question: line.question, quote: line.text, page: line.page, rules,
        discussion: r.lines.map(l => ({page:l.page, speech:l.text, question:l.question})).slice(-50),
        sources, reference:materialName })
      line.result = data.answer
      line.evidence = data.evidence
      line.sourceName = materialName
      const quotes = line.evidence ?? []
      recordEvent(line, quotes.length ? 'check' : 'warning', quotes.length ? `${quotes.length} 条摘录匹配原文` : '未匹配到原文', quotes.length
        ? quotes.map(e => e.id + ' · ' + e.quote).join('\n') : data.answer, 'evidence')
    } catch (e) { line.error = '研读失败：' + (e as Error).message; recordEvent(line, 'warning', '研读失败', line.error) }
    finally { researching.current.delete(line.id); refresh(r); setJobs(n=>n-1) }
  }
  function finalLine(r: Report, ev: { text: string; begin: number; end: number }) {
    const visits = r.visits.filter(v => v.at <= ev.begin + 1)
    const page = visits.at(-1)?.page ?? r.visits[0].page
    const line: Line = { ...ev, id: crypto.randomUUID(), page }
    const spoken = r.lines.map(l => l.text).slice(-32)
    recordEvent(line, 'hook', '字幕定稿', '原话：' + ev.text, 'hooks')
    r.lines.push(line); refresh(r)
    setJobs(n=>n+1)
    pending.current = pending.current.then(async () => {
      try {
        const seen = [...new Set(r.visits.filter(v => v.at <= ev.end).map(v => v.page))]
        const seenPages = seen.slice(-30).map(p => ({page:p, text:texts[p-1]}))
        recordEvent(line, 'rule', '现场分析取材', `已展示页：${seenPages.map(p => p.page).join('、')}。此前 ${spoken.length} 句发言。`, 'session', rules)
        refresh(r)
        const q = await api('question', { rules, page, latest: ev.text, spoken, seenPages,
          previousQuestions:r.lines.filter(l => l.question).map(l => l.question).slice(-15) })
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
    setCanStop(false); setBusy(true); setError(''); setPartial(''); setStatus('连接千问实时识别…')
    try {
      if ((await api('speech-status')).source === 'none') {
        setBusy(false); setStatus(''); setDefinition('speech'); setPane('settings'); return
      }
      const r: Report = { id:crypto.randomUUID(), title, lines:[], visits:[{page:currentPage.current,at:0}] }
      const deck = deckFile.current
      const keep = (audio: Blob) => { void save(r.id+':audio',audio).catch(warn); setAudioUrl(URL.createObjectURL(audio)) }
      stop.current = await listen(file,{
        ready:async () => {
          await save(r.id+':deck',deck)
          if (notes) await save(r.id+':notes',notes)
          await save(r.id,r)
          const list = [{id:r.id,title:title+' · '+new Date().toLocaleString()},...history]
          await save('reports',list)
          setHistory(list); report.current = r; setLines([]); setAudioUrl(''); setPlaying(false)
          if (file) keep(file)
          started.current=performance.now(); r.visits=[{page:currentPage.current,at:0}]
          setStatus(file?'样音转写中':'录音中')
        },
        caption:ev=>{ setPartial(ev.final?'':ev.text); onCaption(ev, caption => finalLine(r,caption)) },
        recording:keep, liveRecording: snapshot => { liveRecording.current = snapshot }, error:warn,
        stopped:()=>{ liveRecording.current = undefined; started.current=0; stop.current=undefined; setBusy(false); setStatus('转写结束'); refresh(r) },
      })
      setCanStop(true)
      if (!alive.current) await stop.current()
    } catch(e) {
      started.current=0; setBusy(false); setStatus('启动失败')
      if (e instanceof DOMException && e.name === 'NotAllowedError') setError('请允许 DSH 使用麦克风，或在「设置 → 材料」中选择示例音频。')
      else if (e instanceof DOMException && e.name === 'NotFoundError') setError('没有找到麦克风。请连接设备，或在「设置 → 材料」中选择示例音频。')
      else warn(e)
    }
  }
  async function reopen(id: string) {
    const [r,f,a,savedNotes] = await Promise.all([read<Report>(id),read<File>(id+':deck'),read<Blob>(id+':audio'),read<string[]>(id+':notes')])
    if (!r || !f) throw new Error('本地记录不完整')
    await loadDeck(f,r.title,savedNotes); setPlaying(false); report.current=r; setLines(r.lines); setAudioUrl(a?URL.createObjectURL(a):'')
    const n=r.lines[0]?.page??r.visits[0].page; setPage(n);currentPage.current=n;setStatus('回看记录')
  }
  const historyButton = useRef<HTMLButtonElement>(null)
  const pdfInput = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; void stop.current?.() } }, [])
  function replay(line: Line) {
    const audio = player.current
    if (!audio) return
    if (!audioUrl && liveRecording.current) {
      const url = URL.createObjectURL(liveRecording.current())
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
      previewUrl.current = url
      audio.src = url
    }
    audio.currentTime = line.begin / 1000
    void audio.play().catch(err => {
      if (err.name !== 'AbortError') warn(err)
    })
  }
  const selectDeck = (file?: File) => {
    if (!file) return
    void openTask(async () => {
      await loadDeck(file)
      setPlaying(false); report.current = undefined; setLines([]); setAudioUrl(''); setPartial('')
      setPane(null)
    })
  }
  async function loadMaterial(file?: File) {
    if (!file) return
    const request = ++materialRequest.current
    setMaterialError(''); setReadingMaterial(true)
    let document: PDFDocumentProxy | undefined
    try {
      if (file.name.toLowerCase().endsWith('.pdf')) document = await openPdf(file)
      const text = document ? (await extract(document)).join('\n') : await file.text()
      if (request === materialRequest.current) { setMaterial(text); setMaterialName(file.name) }
    } catch (err) {
      if (request === materialRequest.current) setMaterialError(err instanceof Error ? err.message : String(err))
    } finally {
      if (request === materialRequest.current) setReadingMaterial(false)
      void document?.destroy()
    }
  }
  const deckName = title.replace(/\.(?:pptx?|pdf)$/i, '')
  function leaveReview() {
    setPane(null)
    requestAnimationFrame(() => historyButton.current?.focus())
  }
  return <main onDragOver={event => event.preventDefault()} onDrop={event => {
    event.preventDefault()
    if (!locked && !pane) selectDeck(event.dataTransfer.files[0])
  }}>
    {error && <p role="alert">{error}</p>}
    {pane === 'history' && <Review entries={history} currentId={report.current?.id}
      current={pdf ? {pdf, lines, audio:audioUrl, snapshot:liveRecording.current} : undefined} locked={locked}
      canStop={canStop} stop={busy ? () => void stop.current?.() : undefined} onReturn={leaveReview}
      onOpen={id => void openTask(async () => { await reopen(id); leaveReview() })}/>}
    <CoachSettings definition={definition} onDefinition={setDefinition} open={pane === 'settings'} onClose={() => setPane(null)} rules={rules} onRules={value => {
        rulesTouched.current = true
        setRules(value)
        void save('followup-rule', value).catch(warn)
      }}
      materialName={materialName} materialError={materialError} reading={readingMaterial} onMaterial={loadMaterial}
      sample={sample} onSample={setSample} locked={locked} canPlay={!!pdf && !locked && !readingMaterial}
      onPlay={() => { setPane(null); void begin(sample) }}/>
    <div hidden={pane === 'history'}>
      <header className="toolbar">
        <div className="title">
          {pdf && <><h1 title={title}>{deckName}</h1>
            <Button size="sm" aria-label="更换课件" title="更换课件" disabled={locked}
              icon={<IconFolderOpenOutlineRegular/>} onClick={() => pdfInput.current?.click()}>{loading ? '打开中…' : '换课件'}</Button></>}
        </div>
        <div className="actions">
          <Button size="sm" ref={historyButton} icon={<IconClockOutlineRegular/>} aria-label="记录" title="演讲记录"
            onClick={() => { player.current?.pause(); setPlaying(false); setPane('history') }}/>
          <Button size="sm" icon={<IconSettingsOutlineRegular/>} aria-label="设置" title="演讲设置" aria-haspopup="dialog" aria-expanded={pane === 'settings'}
            onClick={() => { setDefinition(null); setPane('settings') }}/>
          {pdf && <Button size="sm" className="capture-button" data-active={busy} variant="primary" icon={busy ? <IconStopFillRegular/> : <IconMicrophoneOutlineRegular/>}
            aria-label={busy ? '停止录音' : '开始录音'} title={busy ? '停止录音' : '开始录音'}
            disabled={busy ? !canStop : locked || readingMaterial} onClick={() => busy ? void stop.current?.() : void begin()}/>}
        </div>
      </header>
      <input ref={pdfInput} type="file" hidden aria-label="选择课件" accept=".ppt,.pptx,.pptm,.ppsx,.pdf"
        disabled={locked} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; selectDeck(file) }}/>
      <audio key={report.current?.id ?? 'idle'} ref={player} controls aria-label="原音回听" preload="auto" src={audioUrl || undefined}
        hidden={!playing} onPlay={() => setPlaying(true)} onEnded={() => setPlaying(false)}/>
      {!pdf ? <section className="empty">
        <Button variant="primary" disabled={loading} title="选择 PPTX、PPT 或 PDF" icon={<IconFolderOpenOutlineRegular/>} onClick={() => pdfInput.current?.click()}>
          {loading ? '打开中…' : '打开课件'}
        </Button>
        <small>也可将 PPT 或 PDF 拖到这里</small>
      </section> : <div className="workspace">
        <section className="stage" aria-label="课件与字幕">
          <div className="slide"><Slide pdf={pdf} page={page}/></div>
          <div className="pagebar">
            <Button size="sm" aria-label="上一页" title="上一页" disabled={page <= 1}
              icon={<IconChevronLeftOutlineMedium/>} onClick={() => flip(page-1)}/>
            <label><input key={page} type="number" aria-label="页码" min="1" max={pdf.numPages} defaultValue={page}
              onFocus={e => e.currentTarget.select()}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
              onBlur={e => {
                const n = e.currentTarget.valueAsNumber
                if (Number.isInteger(n) && n >= 1 && n <= pdf.numPages && n !== page) flip(n)
                else e.currentTarget.value = String(page)
              }}/> / {pdf.numPages}</label>
            <Button size="sm" aria-label="下一页" title="下一页" disabled={page >= pdf.numPages}
              icon={<IconChevronRightOutlineMedium/>} onClick={() => flip(page+1)}/>
          </div>
          <div className="stage-footer">
            <div className="subtitle" aria-live="polite"><h2>字幕</h2>
              {busy ? <small className="state capturing">{partial ? '识别中' : status}</small>
                : lines.length === 0 && <small className="state">待录音</small>}
              {(partial || lines.length > 0) && <p>{partial || lines.at(-1)?.text}</p>}
            </div>
            {notes?.[page-1]?.trim() && <section className="speaker-notes" aria-label="本页备注">
              <h2>讲稿</h2>
              <div key={page} tabIndex={0} className="note-text">{notes[page-1]}</div>
            </section>}
          </div>
        </section>
        <QuestionPanel key={report.current?.id ?? 'idle'} lines={lines} page={page} researching={researching.current} flip={flip} traceOpen={traceOpen} setTraceOpen={setTraceOpen} openDefinition={id => { setDefinition(id); setPane('settings') }} replay={audioUrl || liveRecording.current ? replay : undefined}/>
      </div>}
    </div>
  </main>
}
