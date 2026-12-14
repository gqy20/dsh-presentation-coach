import { analysisRules, type DefinitionId } from './definitions'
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
      <dl><dt>字幕定稿</dt><dd>加入现场分析队列</dd>
        <dt>项目试讲</dt><dd>按试讲版本和片号保存发言，页面重排后仍能定位</dd>
        <dt>会话改稿</dt><dd>发送时固定片号，按本轮引用生成预览，讲者确认后才保存</dd>
        <dt>产生追问</dt><dd>启动后台研读</dd><dt>引文命中</dt><dd>逐条独立核查论断</dd><dt>补答定位</dt><dd>挂回原问题，等待讲者确认</dd></dl>
      <small>src/workspace/hooks.ts</small><pre>{coachHookSource.trim()}</pre>
    </>}
    {id === 'evidence' && <>
      <p>按来源逐条匹配原文。摘录至少五个字符，匹配时统一字符形式、忽略空白与大小写。</p>
      <small>src/workspace/evidence.ts</small><pre>{coachEvidenceSource.trim()}</pre>
    </>}
    {id === 'project' && <>
      <small>AGENTS.md</small><pre>{coachProjectText.trim()}</pre>
    </>}
  </section>
}
