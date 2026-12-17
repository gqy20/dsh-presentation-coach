import { useEffect, useRef, useState } from 'react'
import {reportAudio,reportFile} from './recordings'
import {Splitter} from './Splitter'
import {compactDate} from './display'
import { Button, IconChevronLeftOutlineMedium, IconPlayOutlineRegular, IconStopFillRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ReportDetail } from '../client/components/SessionsDialog'
import { createTranslate } from '../client/i18n'
import { read, speechAt, stamp, type Line, type Report } from './storage'
import { checkReport } from './formats'
import { Feedback } from './progress'
import { openSavedDeck, Slide, type SlideDocument } from './slides'

type Entry = {id: string; title: string;date?:number}
type Recording = {linked?:boolean;pdf: SlideDocument; lines: Line[]; audio: string; snapshot?: () => Promise<Blob>}

type Props = {
  initialId?:string
  entries: Entry[]
  currentId?: string
  current?: Recording
  onReturn: () => void
  onOpen: (id: string) => void
  onRevise:(id:string,page:number,lineId?:string)=>void
  conversation:boolean
  locked: boolean
  stop?: () => void
  canStop: boolean
}

function Waveform({url,position,seek}:{url:string;position:number;seek:(ms:number)=>void}){
  const [wave,setWave]=useState<{bars:number[];duration:number}>()
  useEffect(()=>{
    let live=true
    setWave(undefined)
    if(!url)return
    void (async()=>{
      const response=await fetch(url)
      const blob=await response.blob()
      // Retain native playback for long recordings without allocating a second large PCM buffer.
      if(!live||blob.size>48*1024*1024)return
      const context=new OfflineAudioContext(1,1,16000)
      const data=await context.decodeAudioData(await blob.arrayBuffer())
      if(!live||!data.duration)return
      const channel=data.getChannelData(0)
      const bars=Array.from({length:192},(_,i)=>{
        let peak=0
        const start=Math.floor(channel.length*i/192),end=Math.floor(channel.length*(i+1)/192)
        for(let n=start;n<end;n+=Math.max(1,Math.floor((end-start)/1024)))peak=Math.max(peak,Math.abs(channel[n]))
        return peak
      })
      const max=Math.max(.01,...bars)
      setWave({duration:data.duration*1000,bars:bars.map(v=>Math.max(2,Math.sqrt(v/max)*36))})
    })().catch(()=>{})
    return ()=>{live=false}
  },[url])
  if(!wave)return null
  return <div className="coach-wave">
    <svg viewBox="0 0 768 40" preserveAspectRatio="none" aria-hidden="true">
      {wave.bars.map((height,i)=><rect key={i} x={4*i} y={20-height/2} width="2.6" rx="1.3" height={height}
        fill={i/192<=position/wave.duration?'#116455':'#a5c6b9'}/>)}
    </svg>
    <input aria-label="波形定位" type="range" min={0} max={wave.duration} step={1} value={Math.min(position,wave.duration)}
      aria-valuetext={stamp(position)} onChange={e=>seek(Number(e.target.value))}/>
  </div>
}

type Revision={revise?:(page:number,lineId?:string)=>void;conversation:boolean}
function Transcript({recording,revise,conversation}: {recording: Recording}&Revision) {
  const player = useRef<HTMLAudioElement>(null)
  const temporary = useRef<string | undefined>(undefined)
  const [position,setPosition] = useState(0)
  const [playing,setPlaying] = useState(false)
  const [error,setError] = useState('')
  useEffect(() => () => { if (temporary.current) URL.revokeObjectURL(temporary.current) }, [recording.audio])
  const groups = new Map<number, Line[]>()
  const active=speechAt(recording.lines,position)
  for (const line of recording.lines) {
    if (!groups.has(line.page)) groups.set(line.page, [])
    groups.get(line.page)!.push(line)
  }
  const page = active?.page ?? recording.lines[0]?.page ?? 1
  const playable = !!(recording.audio || recording.snapshot)
  async function seek(line: Line) {
    setPosition(line.begin)
    const audio = player.current
    if (!audio || !playable) return
    if (!recording.audio && recording.snapshot) {
      if (temporary.current) URL.revokeObjectURL(temporary.current)
      try { temporary.current = URL.createObjectURL(await recording.snapshot()) } catch(e){setError(String(e));return}
      audio.src = temporary.current
    }
    audio.currentTime = line.begin / 1000
    void audio.play().catch(e => { if (e.name !== 'AbortError') setError(e.message) })
  }
  return <div className="review-layout">
    <div className="review-track">
      {recording.audio&&<Waveform url={recording.audio} position={position} seek={ms=>{
        if(player.current){player.current.currentTime=ms/1000;setPosition(ms)}
      }}/>}
      {playable ? <audio controls aria-label="报告录音" ref={player} preload="metadata" src={recording.audio || undefined}
        onTimeUpdate={e => setPosition(e.currentTarget.currentTime * 1000)} onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}/> : <p className="muted">暂无录音</p>}
      <Feedback progress="" error={error} dismiss={()=>setError('')}/>
    </div>
    <section aria-label="录音与发言" className="transcript">
      <header className="review-actions"><h2>发言与追问</h2>
        {recording.linked&&revise&&<Button size="sm" onClick={()=>revise(page)}>回到本页改稿</Button>}
        {conversation&&recording.linked&&revise&&active&&<Button size="sm" onClick={()=>revise(active.page,active.id)}>引用改稿</Button>}</header>
      {!groups.size && <p className="muted">暂无发言</p>}
      {Array.from(groups, ([n,lines]) => <section key={n} className="speech-group" aria-label={'第 '+n+' 页发言'}>
        <h2>第 {n} 页</h2>
        {lines.map(l => <button key={l.id} className="speech-row" aria-current={active?.id === l.id ? 'true' : undefined}
          title={playable ? '从这句话开始回听' : '查看对应幻灯片'} onClick={() => seek(l)}>
          <span className="speech-time">{playing && active?.id === l.id && <IconPlayOutlineRegular size={12}/>} {stamp(l.begin)}</span>
          <span>{l.text}{l.question&&<strong>{l.question}</strong>}</span>
        </button>)}
      </section>)}
    </section>
    <Splitter area="review" label="调整课件与发言宽度"/>
    <section className="review-slide" aria-label="发言对应课件">
      <div className="slide"><Slide pdf={recording.pdf} page={page}/></div><small className="meta">第 {page} / {recording.pdf.numPages} 页</small>
    </section>
  </div>
}

function ArchivedRecording({id,revise,conversation}: {id:string}&Revision) {
  const [recording,setRecording] = useState<Recording>()
  const [error,setError] = useState('')
  useEffect(() => {
    let disposed = false
    let pdf: SlideDocument | undefined, audio = ''
    void (async () => {
      const [r,file,blob] = await Promise.all([read<Report>(id),reportFile(id,'deck'),reportAudio(id)])
      if (disposed) return
      if (!r || !file) throw new Error('本地报告或课件缺失')
      checkReport(r)
      pdf = await openSavedDeck(file)
      if (disposed) { await pdf.destroy(); return }
      audio = blob ? URL.createObjectURL(blob) : ''
      setRecording({pdf,lines:r.lines,audio,linked:!!r.studio})
    })().catch(e => { if (!disposed) setError(e.message) })
    return () => { disposed=true; if (audio) URL.revokeObjectURL(audio); void pdf?.destroy() }
  },[id])
  if (error) return <p role="alert">{error}</p>
  return recording ? <Transcript recording={recording} revise={revise} conversation={conversation}/> : <p role="status">正在打开记录…</p>
}

export function Review({initialId,entries,currentId,current,onReturn,onOpen,onRevise,conversation,locked,stop,canStop}: Props) {
  const [chosen,setChosen] = useState(initialId??currentId)
  const [legacy, setLegacy] = useState<Entry[]>([])
  const [archiveError, setArchiveError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    fetch('/dsh-presentation-coach/sessions', {signal:controller.signal}).then(async response => {
      if (!response.ok) throw new Error('旧报告列表读取失败')
      const {sessions} = await response.json()
      if (!controller.signal.aborted) setLegacy(sessions.map((s: {id:string; deck?:{fileName:string}; savedAt:string}) =>
        ({id:s.id,date:Date.parse(s.savedAt),title:(s.deck?.fileName || '演讲报告')+' · '+new Date(s.savedAt).toLocaleString()})))
    }).catch(e => { if (!controller.signal.aborted) setArchiveError(e.message) })
    return () => controller.abort()
  }, [])
  entries = [...entries, ...legacy]
  const entry = entries.find(item => item.id === chosen) ?? entries[0]
  const revise=entry&&!locked?(page:number,lineId?:string)=>onRevise(entry.id,page,lineId):undefined
  const oldReport = legacy.some(item => item.id === entry?.id)
  const name = entry?.title ?? ''
  const split = name.lastIndexOf(' · ')
  const title = (split >= 0 ? name.slice(0,split) : name).replace(/\.(pptx?|pdf)$/i,'')
  return <section className="review" aria-label="报告记录">
    <header className="review-head">
      <div className="review-title"><h1>{title || '演讲记录'}</h1>{split >= 0 && <p className="meta" title={name.slice(split+3)}>{entry?.date?compactDate(entry.date):name.slice(split+3)}</p>}</div>
      <div className="actions">
        {entries.length > 1 && <label className="switch-report">切换报告
          <select aria-label="切换报告" value={entry?.id ?? ''} onChange={e=>setChosen(e.currentTarget.value)}>
            {entries.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
          </select></label>}
        {entry && !oldReport && entry.id !== currentId && <Button size="sm" disabled={locked} onClick={()=>onOpen(entry.id)}>打开试讲</Button>}
        {stop && <Button size="sm" className="capture-button" data-active="true" aria-label="停止录音" title="停止录音" disabled={!canStop} icon={<IconStopFillRegular/>} onClick={stop}>停止</Button>}
        <Button size="sm" autoFocus aria-label="返回演讲" icon={<IconChevronLeftOutlineMedium/>} onClick={onReturn}/>
      </div>
    </header>
    <Feedback progress="" error={archiveError} dismiss={()=>setArchiveError('')}/>
    {entry && oldReport ? <ReportDetail key={entry.id} id={entry.id} t={legacyTranslate}/> : !entry ? <p className="muted">暂无演讲记录</p> : entry.id === currentId && current
      ? <Transcript key={entry.id} recording={current} revise={revise} conversation={conversation}/> : <ArchivedRecording key={entry.id} id={entry.id} revise={revise} conversation={conversation}/>}
  </section>
}

const legacyTranslate = createTranslate(undefined)
