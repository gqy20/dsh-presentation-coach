import { useEffect, useRef, useState } from 'react'
import { Button, IconChevronLeftOutlineMedium, IconPlayOutlineRegular, IconStopFillRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ReportDetail } from '../client/components/SessionsDialog'
import { createTranslate } from '../client/i18n'
import { read, stamp, type Line, type Report } from './storage'
import { openSavedDeck, Slide, type SlideDocument } from './slides'

type Entry = {id: string; title: string}
type Recording = {pdf: SlideDocument; lines: Line[]; audio: string; snapshot?: () => Blob}

type Props = {
  entries: Entry[]
  currentId?: string
  current?: Recording
  onReturn: () => void
  onOpen: (id: string) => void
  locked: boolean
  stop?: () => void
  canStop: boolean
}

function Transcript({recording}: {recording: Recording}) {
  const player = useRef<HTMLAudioElement>(null)
  const temporary = useRef<string | undefined>(undefined)
  const [position,setPosition] = useState(0)
  const [playing,setPlaying] = useState(false)
  const [error,setError] = useState('')
  useEffect(() => () => { if (temporary.current) URL.revokeObjectURL(temporary.current) }, [recording.audio])
  const groups = new Map<number, Line[]>()
  let active: Line | undefined
  for (const line of recording.lines) {
    if (!groups.has(line.page)) groups.set(line.page, [])
    groups.get(line.page)!.push(line)
    if (line.begin <= position && (!active || line.begin >= active.begin)) active = line
  }
  const page = active?.page ?? recording.lines[0]?.page ?? 1
  const playable = !!(recording.audio || recording.snapshot)
  function seek(line: Line) {
    setPosition(line.begin)
    const audio = player.current
    if (!audio || !playable) return
    if (!recording.audio && recording.snapshot) {
      if (temporary.current) URL.revokeObjectURL(temporary.current)
      temporary.current = URL.createObjectURL(recording.snapshot())
      audio.src = temporary.current
    }
    audio.currentTime = line.begin / 1000
    void audio.play().catch(e => { if (e.name !== 'AbortError') setError(e.message) })
  }
  return <div className="review-layout">
    <section aria-label="录音与发言" className="transcript">
      {playable ? <audio controls aria-label="报告录音" ref={player} preload="metadata" src={recording.audio || undefined}
        onTimeUpdate={e => setPosition(e.currentTarget.currentTime * 1000)} onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}/> : <p className="muted">本场暂无录音</p>}
      {error && <p role="alert">{error}</p>}
      {!groups.size && <p className="muted">暂无定稿发言</p>}
      {Array.from(groups, ([n,lines]) => <section key={n} className="speech-group" aria-label={'第 '+n+' 页发言'}>
        <h2>第 {n} 页</h2>
        {lines.map(l => <button key={l.id} className="speech-row" aria-current={active?.id === l.id ? 'true' : undefined}
          title={playable ? '从这句话开始回听' : '查看对应幻灯片'} onClick={() => seek(l)}>
          <span className="speech-time">{playing && active?.id === l.id && <IconPlayOutlineRegular size={12}/>} {stamp(l.begin)}</span>
          <span>{l.text}</span>
        </button>)}
      </section>)}
    </section>
    <section className="review-slide" aria-label="发言对应课件">
      <div className="slide"><Slide pdf={recording.pdf} page={page}/></div><small className="meta">第 {page} / {recording.pdf.numPages} 页</small>
    </section>
  </div>
}

function ArchivedRecording({id}: {id:string}) {
  const [recording,setRecording] = useState<Recording>()
  const [error,setError] = useState('')
  useEffect(() => {
    let disposed = false
    let pdf: SlideDocument | undefined, audio = ''
    void (async () => {
      const [r,file,blob] = await Promise.all([read<Report>(id),read<File>(id+':deck'),read<Blob>(id+':audio')])
      if (disposed) return
      if (!r || !file) throw new Error('本地报告或课件缺失')
      pdf = await openSavedDeck(file)
      if (disposed) { await pdf.destroy(); return }
      audio = blob ? URL.createObjectURL(blob) : ''
      setRecording({pdf,lines:r.lines,audio})
    })().catch(e => { if (!disposed) setError(e.message) })
    return () => { disposed=true; if (audio) URL.revokeObjectURL(audio); void pdf?.destroy() }
  },[id])
  if (error) return <p role="alert">{error}</p>
  return recording ? <Transcript recording={recording}/> : <p role="status">正在打开记录…</p>
}

export function Review({entries,currentId,current,onReturn,onOpen,locked,stop,canStop}: Props) {
  const [chosen,setChosen] = useState(currentId)
  const [legacy, setLegacy] = useState<Entry[]>([])
  const [archiveError, setArchiveError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    fetch('/dsh-presentation-coach/sessions', {signal:controller.signal}).then(async response => {
      if (!response.ok) throw new Error('旧报告列表读取失败')
      const {sessions} = await response.json()
      if (!controller.signal.aborted) setLegacy(sessions.map((s: {id:string; deck?:{fileName:string}; savedAt:string}) =>
        ({id:s.id,title:(s.deck?.fileName || '演讲报告')+' · '+new Date(s.savedAt).toLocaleString()})))
    }).catch(e => { if (!controller.signal.aborted) setArchiveError(e.message) })
    return () => controller.abort()
  }, [])
  entries = [...entries, ...legacy]
  const entry = entries.find(item => item.id === chosen) ?? entries[0]
  const oldReport = legacy.some(item => item.id === entry?.id)
  const name = entry?.title ?? ''
  const split = name.lastIndexOf(' · ')
  const title = (split >= 0 ? name.slice(0,split) : name).replace(/\.(pptx?|pdf)$/i,'')
  return <section className="review" aria-label="报告记录">
    <header className="review-head">
      <div><h1>{title || '演讲记录'}</h1>{split >= 0 && <p className="meta">{name.slice(split+3)}</p>}</div>
      <div className="actions">
        {entries.length > 1 && <label className="switch-report">切换报告 ▾
          <select aria-label="切换报告" value={entry?.id ?? ''} onChange={e=>setChosen(e.currentTarget.value)}>
            {entries.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
          </select></label>}
        {entry && !oldReport && entry.id !== currentId && <Button size="sm" disabled={locked} onClick={()=>onOpen(entry.id)}>打开到演讲</Button>}
        {stop && <Button size="sm" className="capture-button" data-active="true" aria-label="停止录音" title="停止录音" disabled={!canStop} icon={<IconStopFillRegular/>} onClick={stop}>停止</Button>}
        <Button size="sm" autoFocus icon={<IconChevronLeftOutlineMedium/>} onClick={onReturn}>返回演讲</Button>
      </div>
    </header>
    {archiveError && <p role="alert">{archiveError}</p>}
    {entry && oldReport ? <ReportDetail key={entry.id} id={entry.id} t={legacyTranslate}/> : !entry ? <p className="muted">暂无演讲记录</p> : entry.id === currentId && current
      ? <Transcript key={entry.id} recording={current}/> : <ArchivedRecording key={entry.id} id={entry.id}/>}
  </section>
}

const legacyTranslate = createTranslate(undefined)
