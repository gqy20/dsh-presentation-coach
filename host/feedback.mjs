/**
 * Runtime feedback inbox.
 *
 * Agent reports are untrusted data. They are written append-only under
 * <DSH_HOME>/talk-lab/feedback, never into project source. Triage state is a
 * separate file so the inbox itself stays immutable.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { redactSecrets } from './redact.mjs'
import { tag } from './log.mjs'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const KINDS = new Set(['prompt_issue', 'tool_issue', 'rule_conflict', 'model_failure', 'ux_issue', 'other'])
const SEVERITIES = new Set(['low', 'medium', 'high'])
export const FEEDBACK_SCHEMA_VERSION = 1
export const FEEDBACK_KINDS = [...KINDS]
export const FEEDBACK_SEVERITIES = [...SEVERITIES]
export const FEEDBACK_STATUSES = ['open', 'triage', 'accepted', 'fixed', 'wontfix']
const LIMITS = { summary: 300, evidence: 2000, proposed: 4000 }
const cooldowns = new Map()
let metadata

function home() {
  return process.env.DSH_HOME ?? process.cwd()
}

export function feedbackDir() {
  return join(home(), 'talk-lab', 'feedback')
}

export function statePath() {
  return join(home(), 'talk-lab', 'feedback-state.json')
}

function redact(value, limit) {
  return redactSecrets(value, limit)
}

async function readMetadata() {
  if (metadata) return metadata
  const [definitions, pkg] = await Promise.all([
    readFile(join(packageRoot, 'definitions.json'), 'utf8').then(JSON.parse),
    readFile(join(packageRoot, 'package.json'), 'utf8').then(JSON.parse),
  ])
  metadata = {
    pluginVersion: String(pkg.version ?? ''),
    promptVersion: Number(definitions.promptVersion ?? 0),
    promptHash: String(definitions.promptHash ?? ''),
  }
  return metadata
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function fingerprintOf(input, promptVersion = 0) {
  const kind = KINDS.has(input.kind) ? input.kind : 'other'
  const summary = redact(input.summary, LIMITS.summary).toLowerCase().replace(/\s+/g, ' ')
  return digest(JSON.stringify({ kind, summary, promptVersion })).slice(0, 16)
}

export function validateFeedback(record) {
  const errors = []
  if (!record || typeof record !== 'object') return { ok: false, errors: ['记录必须是对象'] }
  if (record.schemaVersion !== FEEDBACK_SCHEMA_VERSION) errors.push('schemaVersion 必须为 1')
  if (typeof record.id !== 'string' || !record.id) errors.push('id 必须是非空字符串')
  if (!/^[a-f0-9]{16}$/.test(record.fingerprint ?? '')) errors.push('fingerprint 必须是 16 位十六进制')
  if (!KINDS.has(record.kind)) errors.push('kind 不在允许范围')
  if (!SEVERITIES.has(record.severity)) errors.push('severity 不在允许范围')
  if (typeof record.summary !== 'string' || !record.summary.trim()) errors.push('summary 不能为空')
  if (typeof record.pluginVersion !== 'string') errors.push('pluginVersion 必须是字符串')
  if (!Number.isInteger(record.promptVersion) || record.promptVersion < 0) errors.push('promptVersion 必须是非负整数')
  if (!/^[a-f0-9]{64}$/.test(record.promptHash ?? '')) errors.push('promptHash 必须是 64 位十六进制')
  for (const field of ['createdAt', 'firstSeen', 'lastSeen']) {
    if (typeof record[field] !== 'string' || Number.isNaN(Date.parse(record[field]))) errors.push(`${field} 必须是 ISO 时间`)
  }
  if (!Number.isInteger(record.count) || record.count < 1) errors.push('count 必须是正整数')
  if (!Array.isArray(record.occurrences)) errors.push('occurrences 必须是数组')
  if (record.sessionId !== undefined && !/^[a-f0-9]{16}$/.test(record.sessionId)) errors.push('sessionId 必须是 16 位十六进制')
  if (record.evidence !== undefined && typeof record.evidence !== 'string') errors.push('evidence 必须是字符串')
  if (record.proposed !== undefined && typeof record.proposed !== 'string') errors.push('proposed 必须是字符串')
  if (record.model !== undefined && typeof record.model !== 'string') errors.push('model 必须是字符串')
  return { ok: errors.length === 0, errors }
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return fallback
  }
}

async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

export async function writeFeedback(input, log) {
  const kind = KINDS.has(input.kind) ? input.kind : 'other'
  const severity = SEVERITIES.has(input.severity) ? input.severity : 'medium'
  const summary = redact(input.summary, LIMITS.summary)
  if (!summary) {
    log?.warn('feedback', 'rejected', { reason: 'empty summary', kind })
    throw new Error('反馈摘要不能为空')
  }
  const evidence = redact(input.evidence, LIMITS.evidence)
  const proposed = redact(input.proposed, LIMITS.proposed)
  const sessionId = typeof input.sessionId === 'string' && input.sessionId ? input.sessionId : ''
  const model = typeof input.model === 'string' ? input.model.slice(0, 120) : undefined
  if (sessionId) {
    const last = cooldowns.get(sessionId) ?? 0
    if (Date.now() - last < 2000) {
      log?.warn('feedback', 'rate limited', { session: tag(sessionId), kind })
      throw new Error('反馈提交过于频繁，请稍后再试')
    }
    cooldowns.set(sessionId, Date.now())
  }
  const info = await readMetadata()
  const fingerprint = fingerprintOf({ kind, summary }, info.promptVersion)
  const path = join(feedbackDir(), fingerprint + '.json')
  const existing = await readJson(path)
  const now = new Date().toISOString()
  const occurrence = { at: now, evidence, pluginVersion: info.pluginVersion, session: tag(sessionId), traceId: input.traceId, code: input.code }
  const record = existing?.fingerprint === fingerprint ? {
    ...existing,
    schemaVersion: FEEDBACK_SCHEMA_VERSION,
    evidence,
    proposed: proposed || existing.proposed,
    model: model || existing.model,
    lastSeen: now,
    count: Number(existing.count ?? 1) + 1,
    occurrences: [...(existing.occurrences ?? []), occurrence].slice(-5),
  } : {
    schemaVersion: FEEDBACK_SCHEMA_VERSION,
    id: 'fb-' + randomUUID(),
    fingerprint,
    kind,
    severity,
    summary,
    evidence,
    proposed: proposed || undefined,
    pluginVersion: info.pluginVersion,
    promptVersion: info.promptVersion,
    promptHash: info.promptHash,
    sessionId: sessionId ? digest(sessionId).slice(0, 16) : undefined,
    model,
    createdAt: now,
    firstSeen: now,
    lastSeen: now,
    count: 1,
    occurrences: [occurrence],
  }
  await writeJson(path, record)
  log?.info('feedback', 'recorded', {
    fingerprint,
    kind,
    severity,
    count: record.count,
    deduped: record.count > 1,
    session: tag(sessionId), traceId: occurrence.traceId, code: occurrence.code,
  })
  return record
}

export async function loadState() {
  const state = await readJson(statePath(), { schemaVersion: FEEDBACK_SCHEMA_VERSION, items: {} })
  const items = {}
  for (const [key, value] of Object.entries(state?.items ?? {})) {
    if (!/^[a-f0-9]{16}$/.test(key)) continue
    items[key] = {
      status: FEEDBACK_STATUSES.includes(value?.status) ? value.status : 'open',
      assignee: typeof value?.assignee === 'string' ? value.assignee : '',
      commit: typeof value?.commit === 'string' ? value.commit : '',
    }
  }
  return { schemaVersion: FEEDBACK_SCHEMA_VERSION, items }
}

export async function saveState(state) {
  await writeJson(statePath(), { schemaVersion: FEEDBACK_SCHEMA_VERSION, items: state.items ?? {} })
}

export async function loadFeedbackDetailed() {
  let names
  try {
    names = await readdir(feedbackDir())
  } catch {
    return { records: [], invalid: [] }
  }
  const records = []
  const invalid = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const record = await readJson(join(feedbackDir(), name))
    if (!record?.fingerprint) continue
    if (record.schemaVersion === undefined) record.schemaVersion = FEEDBACK_SCHEMA_VERSION
    const checked = validateFeedback(record)
    if (!checked.ok) invalid.push({ file: name, errors: checked.errors })
    else records.push(record)
  }
  return { records, invalid }
}

export async function loadFeedback() {
  return (await loadFeedbackDetailed()).records
}

const rank = { high: 0, medium: 1, low: 2 }

export async function triageFeedback({ since, openOnly } = {}) {
  const [{ records, invalid }, state] = await Promise.all([loadFeedbackDetailed(), loadState()])
  const cutoff = since ? Date.parse(since) : undefined
  const items = records
    .filter(record => !cutoff || Date.parse(record.lastSeen) >= cutoff)
    .map(record => {
      const entry = state.items[record.fingerprint] ?? {}
      return { ...record, status: entry.status ?? 'open', assignee: entry.assignee ?? '', commit: entry.commit ?? '' }
    })
    .filter(item => !openOnly || item.status === 'open')
    .sort((a, b) => (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3)
      || b.count - a.count || Date.parse(b.lastSeen) - Date.parse(a.lastSeen))
  const byKind = {}
  for (const item of items) byKind[item.kind] = (byKind[item.kind] ?? 0) + 1
  return {
    schemaVersion: FEEDBACK_SCHEMA_VERSION,
    items,
    total: items.length,
    open: items.filter(item => item.status === 'open').length,
    byKind,
    invalid,
  }
}

export function applyFeedback(ctx, sessionFor, log, lookup) {
  if (!ctx.tools?.register) return () => {}
  const tool = {
    name: 'coach_feedback',
    description: '提交运行时问题线索。只在讲者开启「允许反馈」且用户要求或反复失败时使用。kind、severity、summary 必填：kind 为 prompt_issue、tool_issue、rule_conflict、model_failure、ux_issue 或 other；severity 为 low、medium、high；summary 一句话。evidence 只放最小必要片段，不要包含密钥或完整对话；proposed 可附建议修改。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'severity', 'summary'],
      properties: {
        kind: { type: 'string', enum: [...KINDS] },
        summary: { type: 'string' },
        evidence: { type: 'string' },
        severity: { type: 'string', enum: [...SEVERITIES] },
        proposed: { type: 'string' },
        traceId: { type: 'string', description: '本会话 ppt_studio 失败回执中的 traceId（可选）' },
      },
    },
    output: { schema: { type: 'string' }, render: (_value, text) => [{ type: 'text', text }] },
    async execute(value, execution) {
      execution.signal.throwIfAborted()
      const sessionId = sessionFor(execution.agent)
      if (!sessionId) {
        log?.warn('feedback', 'rejected', { reason: 'feedback disabled' })
        throw new Error('讲者未开启「允许反馈」')
      }
      const code = value.traceId && lookup?.(sessionId,value.traceId)
      if (value.traceId !== undefined && !code) throw new Error('请使用本会话最近的失败追踪号，或省略 traceId')
      const selection = ctx.agentDefaultModel?.currentSelection?.()
      const record = await writeFeedback({
        ...value,
        code: code || undefined,
        sessionId,
        model: selection ? [selection.provider, selection.model].filter(Boolean).join('/') : undefined,
      }, log)
      return '已记录反馈 ' + record.id + '（' + record.fingerprint + '）。'
    },
  }
  const dispose = ctx.tools.register(tool)
  return () => {
    if (typeof dispose === 'function') dispose()
    else if (dispose && typeof dispose.dispose === 'function') dispose.dispose()
  }
}
