import { analysisRules, type DefinitionId } from './definitions'
import {TextDetail} from './TextDetail'
// The build embeds the exact source shipped with this plugin.
declare const coachHookSource: string
declare const coachEvidenceSource: string
declare const coachProjectText: string

export function DefinitionPanel({id, rules, edit, locked}: {
  id: DefinitionId; rules: string; edit: (value: string) => void; locked: boolean
}) {
  const list=(clauses:readonly string[])=><ul className="coach-rule-list">{clauses.map(clause=><li key={clause}>{clause}</li>)}</ul>
  return <section key={id} className="coach-def-body" aria-label="定义原文">
    {id === 'session' && <label className="coach-session-rule">现场分析与研读 · DSH 默认模型
      <textarea aria-label="本场追问规则" value={rules} disabled={locked} rows={4} onChange={e => edit(e.currentTarget.value)}/>
    </label>}
    {id==='question'&&list(analysisRules.question)}
    {id==='research'&&<>
      <section className="coach-rule-group"><h4>研读文献</h4>{list(analysisRules.research)}</section>
      <section className="coach-rule-group"><h4>独立核查</h4>{list(analysisRules.review)}</section>
    </>}
    {id === 'hooks' && <>
      <table className="coach-hooks" aria-label="事件钩子">
        <thead><tr><th scope="col">触发事件</th><th scope="col">自动操作</th></tr></thead>
        <tbody>{[['字幕定稿','分析发言'],['产生追问','研读文献'],['引文命中','逐条核对论断'],['补答定位','关联原问题，待确认']].map(([event,result])=>
          <tr key={event}><th scope="row">{event}</th><td>{result}</td></tr>)}</tbody>
      </table>
      <div className="coach-rule-footer">
        <small>试讲发言按版本和片号关联</small>
        <TextDetail label="查看源码" title="事件钩子 · hooks.ts" text={coachHookSource}/>
      </div>
    </>}
    {id === 'evidence' && <>
      <p>按来源核对原文，统一字符形式，忽略空白和大小写。</p>
      <div className="coach-rule-footer">
        <small>每条摘录至少 5 个字符</small>
        <TextDetail label="查看源码" title="引文核对 · evidence.ts" text={coachEvidenceSource}/>
      </div>
    </>}
    {id === 'project' && <>
      <small>AGENTS.md</small><pre>{coachProjectText.trim()}</pre>
    </>}
  </section>
}
