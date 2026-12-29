import { analysisRules, type DefinitionId } from './definitions'
import {TextDetail} from './TextDetail'
// The build embeds the exact source shipped with this plugin.
declare const coachHookSource: string
declare const coachEvidenceSource: string
declare const coachProjectText: string

export function DefinitionPanel({id, rules, edit, locked}: {
  id: DefinitionId; rules: string; edit: (value: string) => void; locked: boolean
}) {
  const clauses = id === 'question' || id === 'research' ? [...analysisRules[id], ...(id === 'research' ? analysisRules.review : [])] : undefined
  return <section key={id} className="coach-def-body" aria-label="定义原文">
    {id === 'session' && <label className="coach-session-rule">现场分析与研读 · DSH 默认模型
      <textarea aria-label="本场追问规则" value={rules} disabled={locked} rows={4} onChange={e => edit(e.currentTarget.value)}/>
    </label>}
    {clauses && <ul className="coach-rule-list">{clauses.map(clause => <li key={clause}>{clause}</li>)}</ul>}
    {id === 'hooks' && <>
      <ol className="coach-flow">
        {[['字幕定稿','分析发言'],['产生追问','研读文献'],['引文命中','逐条核对论断'],['补答定位','关联原问题，待确认']].map(([event,result])=>
          <li key={event}><strong>{event}</strong><span>{result}</span></li>)}
      </ol>
      <dl><dt>试讲</dt><dd>按版本和片号关联发言</dd></dl>
      <TextDetail label="查看源码" title="事件钩子 · hooks.ts" text={coachHookSource}/>
    </>}
    {id === 'evidence' && <>
      <p>每条摘录至少 5 个字符。按来源核对原文，统一字符形式，忽略空白和大小写。</p>
      <TextDetail label="查看源码" title="引文核对 · evidence.ts" text={coachEvidenceSource}/>
    </>}
    {id === 'project' && <>
      <small>AGENTS.md</small><pre>{coachProjectText.trim()}</pre>
    </>}
  </section>
}
