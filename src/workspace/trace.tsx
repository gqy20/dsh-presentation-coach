import { stamp, type Line, type TraceEvent } from './storage'
import type { DefinitionId } from './definitions'

const labels = { hook: '触发', rule: '取材', check: '核对', result: '结果', warning: '注意' }

export function recordEvent(line: Line, kind: TraceEvent['kind'], title: string, detail: string, definition?: DefinitionId, ruleSnapshot?: string) {
  (line.trace ??= []).push({ at: Date.now(), kind, title, detail, definition, ruleSnapshot:ruleSnapshot??line.rules, snapshot:line.snapshot })
}

export function RunTrace({ lines, openDefinition }: { lines: Line[]; openDefinition: (id: DefinitionId) => void }) {
  const events = lines.flatMap(line => (line.trace ?? []).map((event, index) => ({
    event, model:line.model, key: line.id + '/' + index, begin: line.begin,
  }))).sort((a,b) => a.event.at - b.event.at)
  if (!events.length) return <p className="muted">{lines.length ? '本页没有过程记录' : '发言定稿后显示过程'}</p>
  return <ol className="coach-trace" aria-label="本页运行过程" aria-live="polite" aria-relevant="additions">
    {events.map(({event, key, begin, model}) => {
      const detail=event.detail.startsWith(event.title+'：')?event.detail.slice(event.title.length+1):event.detail
      const timestamp=new Date(event.at)
      return <li key={key} data-kind={event.kind}>
        <div className="trace-head">
          <span className="trace-type">{labels[event.kind]}</span>
          <span className="trace-title">{event.title}</span>
          <time dateTime={timestamp.toISOString()} title={timestamp.toLocaleString('zh-CN')}>原音 {stamp(begin)}</time>
        </div>
        {detail&&detail!==event.title&&event.title!=='本句无需追问'&&<p>{detail}</p>}
        {event.kind==='rule'&&event.ruleSnapshot&&<p className="trace-input">{event.ruleSnapshot}</p>}
        {(event.definition||event.kind==='rule'&&event.snapshot)&&<footer>
          {event.kind==='rule'&&event.snapshot&&<small title={'材料与规则 SHA-256 · '+event.snapshot}>{model&&model+' · '}{event.snapshot.slice(0,8)}</small>}
          {event.definition&&<button type="button" className="citation" onClick={()=>openDefinition(event.definition!)}>当前定义</button>}
        </footer>}
      </li>
    })}
  </ol>
}
