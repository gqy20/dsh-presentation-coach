import { stamp, type Line, type TraceEvent } from './storage'
import type { DefinitionId } from './definitions'
import { Icon } from '../studio/Tools'
import {TextDetail} from './TextDetail'

const labels = { hook: '触发', rule: '取材', check: '核对', result: '结果', warning: '注意' }

export function recordEvent(line: Line, kind: TraceEvent['kind'], title: string, detail: string, definition?: DefinitionId, ruleSnapshot?: string) {
  (line.trace ??= []).push({ at: Date.now(), kind, title, detail, definition, ruleSnapshot:ruleSnapshot??line.rules, snapshot:line.snapshot })
}

export function RunTrace({ lines, openDefinition, replay }: { lines: Line[]; openDefinition: (id: DefinitionId) => void; replay?:(line:Line)=>void }) {
  const groups=lines.filter(line=>line.trace?.length).sort((left,right)=>left.begin-right.begin)
  if(!groups.length)return <div className="coach-log-empty"><Icon name="clock"/>{lines.length?'暂无记录':'等待发言'}</div>
  let previousRule:string|undefined
  return <ol className="coach-trace" aria-label="本页运行过程">
    {groups.map(line=>{
      const events=line.trace!.map((event,index)=>({event,index})).sort((left,right)=>left.event.at-right.event.at)
      const version=events.find(({event})=>event.title==='关联制作版本')?.event.detail
      const metadata=[version,line.model,line.snapshot&&'SHA-256 · '+line.snapshot].filter(Boolean).join('\n')
      return <li key={line.id}>
        <div className="trace-head">
          <button type="button" className="citation timestamp" disabled={!replay} aria-label={'回听原话 '+stamp(line.begin)} onClick={()=>replay?.(line)}>
            {replay&&<Icon name="play" size={13}/>}{stamp(line.begin)}
          </button>
          <span>{line.text}</span>
          {metadata&&<span className="trace-meta" title={metadata} aria-label={metadata} role="img"><Icon name="file" size={14}/></span>}
        </div>
        {events.map(({event,index})=>{
          if(event.title==='字幕定稿'||event.title==='关联制作版本')return null
          const {definition,title,kind,ruleSnapshot}=event
          const showRule=kind==='rule'&&ruleSnapshot&&ruleSnapshot!==previousRule
          if(kind==='rule')previousRule=ruleSnapshot
          const detail=event.detail.startsWith(title+'：')?event.detail.slice(title.length+1):event.detail
          const time=new Date(event.at).toLocaleString('zh-CN')
          return <div className="trace-row" key={index} data-kind={kind}>
            <span className="trace-type" title={time}>{labels[kind]}</span>
            <div>
              {definition?<button type="button" className="citation" title="查看当前定义" aria-label={title+' · 查看当前定义'} onClick={()=>openDefinition(definition)}>{title}</button>:title}
              {detail&&detail!==title&&title!=='本句无需追问'&&<p>{detail}</p>}
              {showRule&&ruleSnapshot&&<TextDetail label="查看当时规则" title="本次传入的规则" text={ruleSnapshot}/>}
            </div>
          </div>
        })}
      </li>
    })}
  </ol>
}
