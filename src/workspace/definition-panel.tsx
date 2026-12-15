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
    {id === 'session' && <label className="coach-session-rule">用于现场分析和研读
      <textarea aria-label="本场追问规则" value={rules} disabled={locked} rows={4} onChange={e => edit(e.currentTarget.value)}/>
    </label>}
    {clauses && <ul className="coach-rule-list">{clauses.map(clause => <li key={clause}>{clause}</li>)}</ul>}
    {id === 'hooks' && <>
      <ol className="coach-flow">
        {[['字幕定稿','分析当前发言'],['产生追问','启动文献研读'],['引文命中','逐条核对论断'],['补答定位','关联原问题，等待确认']].map(([event,result])=>
          <li key={event}><strong>{event}</strong><span aria-hidden="true">→</span>{result}</li>)}
      </ol>
      <dl><dt>项目试讲</dt><dd>按版本和片号关联发言</dd>
        <dt>会话改稿</dt><dd>只修改发送时授权的页面。自动应用默认开启，关闭后需手动确认。</dd></dl>
      <TextDetail label="查看源码" title="事件钩子 · hooks.ts" text={coachHookSource}/>
    </>}
    {id === 'evidence' && <>
      <p>按来源逐条匹配原文。摘录至少五个字符，匹配时统一字符形式、忽略空白与大小写。</p>
      <TextDetail label="查看源码" title="引文核对 · evidence.ts" text={coachEvidenceSource}/>
    </>}
    {id === 'project' && <>
      <small>AGENTS.md</small><pre>{coachProjectText.trim()}</pre>
    </>}
  </section>
}
