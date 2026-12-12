import { stamp, type Line, type TraceEvent } from './storage'
import type { DefinitionId } from './definitions'

const labels = { hook: '触发', rule: '取材', check: '核对', result: '结果', warning: '注意' }

export function recordEvent(line: Line, kind: TraceEvent['kind'], title: string, detail: string, definition?: DefinitionId, ruleSnapshot?: string) {
  (line.trace ??= []).push({ at: Date.now(), kind, title, detail, definition, ruleSnapshot:ruleSnapshot??line.rules, snapshot:line.snapshot })
}

export function RunTrace({ lines, openDefinition }: { lines: Line[]; openDefinition: (id: DefinitionId) => void }) {
  const events = lines.flatMap(line => (line.trace ?? []).map((event, index) => ({
    event, model:line.model, key: line.id + '/' + index, begin: line.begin, page: line.page,
  }))).sort((a,b) => a.event.at - b.event.at)
  if (!events.length) return <p className="muted">{lines.length ? '本页没有过程记录' : '发言定稿后显示过程'}</p>
  return <ol className="coach-trace" aria-label="本页运行过程" aria-live="polite" aria-relevant="additions">
    {events.map(({event, key, begin, page, model}) => <li key={key} data-kind={event.kind}>
        <div className="trace-head">
          <span className="trace-type">{labels[event.kind]}</span>
          <span className="trace-title">{event.title}</span>
          <time dateTime={new Date(event.at).toISOString()}>{new Date(event.at).toLocaleTimeString('zh-CN',{hour12:false})}</time>
        </div>
        <p>{event.detail}</p>
        {event.kind==='rule' && event.ruleSnapshot !== undefined && <p className="trace-input">本次传入的规则 · {event.ruleSnapshot || '空'}</p>}
        {event.kind==='rule' && event.snapshot && <small className="muted" title={event.snapshot}>{model && model+' · '}材料与规则 · SHA-256 {event.snapshot.slice(0,12)}</small>}
        <footer>
          <small>第 {page} 页 · 原音 {stamp(begin)}</small>
          {event.definition && <button type="button" className="citation" onClick={() => openDefinition(event.definition!)}>查看当前定义</button>}
        </footer>
    </li>)}
  </ol>
}
