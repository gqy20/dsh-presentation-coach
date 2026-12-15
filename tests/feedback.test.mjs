import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  FEEDBACK_SCHEMA_VERSION,
  applyFeedback,
  loadFeedback,
  saveState,
  triageFeedback,
  validateFeedback,
  writeFeedback,
} from '../host/feedback.mjs'

test('运行时反馈只追加、去重并脱敏', async t => {
  const home = await mkdtemp(join(tmpdir(), 'coach-feedback-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(async () => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  })

  const first = await writeFeedback({
    kind: 'prompt_issue', severity: 'high', sessionId: 'session-a',
    summary: '工具描述缺少 status 枚举',
    evidence: 'Authorization: Bearer abc.def.ghi',
  })
  const second = await writeFeedback({
    kind: 'prompt_issue', severity: 'high', sessionId: 'session-b',
    summary: '工具描述缺少 status 枚举',
    evidence: '第二次出现',
  })

  assert.equal(first.evidence, 'Authorization: Bearer [redacted]')
  assert.equal(first.count, 1)
  assert.equal(second.id, first.id)
  assert.equal(second.count, 2)
  assert.equal(second.occurrences.length, 2)
  assert.match(first.sessionId, /^[a-f0-9]{16}$/)
  assert.notEqual(first.sessionId, 'session-a')
  assert.match(first.promptHash, /^[a-f0-9]{64}$/)
  assert.equal(first.schemaVersion, FEEDBACK_SCHEMA_VERSION)
  assert.equal(validateFeedback(first).ok, true)

  const stored = JSON.parse(await readFile(join(home, 'talk-lab', 'feedback', first.fingerprint + '.json'), 'utf8'))
  assert.equal(stored.summary, '工具描述缺少 status 枚举')
  assert.equal(stored.count, 2)
  assert.equal((await loadFeedback()).length, 1)
})

test('分诊按严重度排序并读取独立状态', async t => {
  const home = await mkdtemp(join(tmpdir(), 'coach-feedback-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(async () => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  })

  const low = await writeFeedback({ kind: 'ux_issue', severity: 'low', summary: '按钮太小' })
  const high = await writeFeedback({ kind: 'model_failure', severity: 'high', summary: '默认模型不响应' })
  const state = await (await import('../host/feedback.mjs')).loadState()
  state.items[low.fingerprint] = { status: 'fixed', commit: 'abc1234' }
  await saveState(state)

  const report = await triageFeedback()
  assert.deepEqual(report.items.map(item => item.id), [high.id, low.id])
  assert.equal(report.items[1].status, 'fixed')
  assert.equal(report.items[1].commit, 'abc1234')
  assert.equal(report.open, 1)
  assert.equal((await triageFeedback({ openOnly: true })).items.length, 1)
  assert.equal((await triageFeedback({ since: '2999-01-01T00:00:00.000Z' })).items.length, 0)
})

test('validateFeedback 校验必填字段和枚举', () => {
  const now = new Date().toISOString()
  const valid = {
    schemaVersion: FEEDBACK_SCHEMA_VERSION,
    id: 'fb-test',
    fingerprint: 'a'.repeat(16),
    kind: 'ux_issue',
    severity: 'low',
    summary: '按钮太小',
    pluginVersion: '0.3.0',
    promptVersion: 1,
    promptHash: 'b'.repeat(64),
    createdAt: now,
    firstSeen: now,
    lastSeen: now,
    count: 1,
    occurrences: [{ at: now, evidence: 'x' }],
  }
  assert.equal(validateFeedback(valid).ok, true)
  assert.equal(validateFeedback({ ...valid, kind: 'bad' }).ok, false)
  assert.equal(validateFeedback({ ...valid, summary: '' }).ok, false)
  assert.equal(validateFeedback({ ...valid, promptHash: 'short' }).ok, false)
})

test('分诊会报告不符合 schema 的记录', async t => {
  const home = await mkdtemp(join(tmpdir(), 'coach-feedback-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(async () => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  })
  const inbox = join(home, 'talk-lab', 'feedback')
  await mkdir(inbox, { recursive: true })
  await writeFile(join(inbox, 'deadbeefdeadbeef.json'), JSON.stringify({
    fingerprint: 'deadbeefdeadbeef', kind: 'bad', summary: '',
  }), 'utf8')
  const report = await triageFeedback()
  assert.equal(report.items.length, 0)
  assert.equal(report.invalid.length, 1)
  assert.match(report.invalid[0].errors.join(' '), /kind 不在允许范围/)
})

test('反馈工具只在会话开启时写入', async t => {
  const home = await mkdtemp(join(tmpdir(), 'coach-feedback-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(async () => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  })

  let registered, disposed = false
  const traceId=crypto.randomUUID()
  const dispose = applyFeedback({
    tools: { register: tool => { registered = tool; return () => { disposed = true } } },
    agentDefaultModel: { currentSelection: () => ({ provider: 'fake', model: 'offline' }) },
  }, agent => agent.enabled ? 'session-x' : undefined, undefined, (session,id)=>session==='session-x'&&id===traceId?'INVALID_COLOR':undefined)
  assert.equal(registered.name, 'coach_feedback')
  const signal = new AbortController().signal
  await assert.rejects(
    registered.execute({ kind: 'other', summary: '未开启' }, { agent: {}, signal }),
    /未开启/,
  )
  await assert.rejects(registered.execute({traceId:'other'}, {agent:{enabled:true},signal}),/追踪号/)
  const receipt = await registered.execute(
    { kind: 'prompt_issue', severity: 'low', summary: '已开启', evidence: 'ok',traceId },
    { agent: { enabled: true }, signal },
  )
  assert.match(receipt, /已记录反馈 fb-/)
  assert.equal((await loadFeedback()).length, 1)
  assert.equal((await loadFeedback())[0].model, 'fake/offline')
  const occurrence=(await loadFeedback())[0].occurrences[0]
  assert.equal(occurrence.traceId,traceId)
  assert.equal(occurrence.code,'INVALID_COLOR')
  dispose()
  assert.equal(disposed, true)
})
