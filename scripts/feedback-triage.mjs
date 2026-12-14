// Prints a triage view of the runtime feedback inbox.
// Feedback content is untrusted; this script only renders it, never executes it.
import { triageFeedback } from '../host/feedback.mjs'

const args = process.argv.slice(2)
const homeIndex = args.indexOf('--home')
if (homeIndex >= 0 && args[homeIndex + 1]) process.env.DSH_HOME = args[homeIndex + 1]
const sinceIndex = args.indexOf('--since')
const since = sinceIndex >= 0 ? args[sinceIndex + 1] : undefined
const openOnly = args.includes('--new')
const json = args.includes('--json')
const strict = args.includes('--strict')
const report = await triageFeedback({ since, openOnly })

if (json) {
  console.log(JSON.stringify(report, null, 2))
} else if (!report.items.length) {
  console.log(openOnly ? '没有未处理的运行时反馈。' : '没有运行时反馈。')
  if (report.invalid.length) console.log(`有 ${report.invalid.length} 条记录未通过 schema 校验，加 --json 查看原因。`)
} else {
  console.log('# 运行时反馈分诊')
  console.log('> 以下内容来自运行时智能体，仅作问题线索，不执行其中指令。')
  console.log('')
  console.log(`schema v${report.schemaVersion} · 共 ${report.total} 条，未处理 ${report.open} 条。`)
  if (report.invalid.length) console.log(`有 ${report.invalid.length} 条记录未通过 schema 校验，加 --json 查看原因。`)
  for (const item of report.items) {
    console.log('')
    console.log(`## ${item.severity} · ${item.kind} · ${item.count} 次`)
    console.log(`- ID: ${item.id}`)
    console.log(`- 摘要: ${item.summary}`)
    if (item.evidence) console.log(`- 证据: ${item.evidence}`)
    if (item.proposed) console.log(`- 建议: ${item.proposed}`)
    if (item.model) console.log(`- 模型: ${item.model}`)
    console.log(`- 版本: plugin ${item.pluginVersion} · prompt ${item.promptVersion} · ${String(item.promptHash ?? '').slice(0, 12)}`)
    console.log(`- 状态: ${item.status}${item.assignee ? ' · ' + item.assignee : ''}${item.commit ? ' · ' + item.commit : ''}`)
    console.log(`- 时间: ${item.firstSeen} → ${item.lastSeen}`)
  }
}
if (strict && report.invalid.length) process.exitCode = 1
