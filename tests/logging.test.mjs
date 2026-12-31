import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { createLogger, tag } from '../host/log.mjs'
import { listLogFiles, logDir, matches, parseLine, formatEntry } from '../scripts/logs.mjs'
import { traced } from '../host/request.mjs'

const at = new Date(2026, 11, 14, 10, 0, 0)

test('诊断面板只接收允许的工具和非负分段时长',async()=>{
  const logger=createLogger({home:()=>undefined})
  logger.info('studio','tool completed',{action:'batch',session:'123abc456def',validateMs:0,queueMs:6.5,ackMs:300,mediaMs:10,notes:'保密'})
  logger.info('studio','tool failed',{action:'保密',validateMs:-1,queueMs:Infinity,mediaMs:'保密'})
  const [invalid,row]=logger.recent()
  assert.equal(row.tool,'batch')
  assert.deepEqual([row.validateMs,row.queueMs,row.ackMs,row.mediaMs],[0,6.5,300,10])
  assert.equal(invalid.validateMs,undefined)
  assert.equal(invalid.queueMs,undefined)
  assert.deepEqual(logger.recent('123abc456def'),[row])
  assert.doesNotMatch(JSON.stringify(logger.recent()),/保密|123abc456def/)
  await logger.close()
})

async function tempHome(t) {
  const home = await mkdtemp(join(tmpdir(), 'coach-log-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  return home
}

async function linesIn(home, name) {
  const text = await readFile(join(logDir(home), name), 'utf8')
  return text.split('\n').filter(Boolean).map(parseLine)
}

test('宿主日志按级别写入 JSONL，并脱敏字段与嵌套值', async t => {
  const home = await tempHome(t)
  const logger = createLogger({
    home: () => home,
    level: 'debug',
    now: () => at,
    consoleErrors: false,
  })
  t.after(() => logger.close())
  logger.debug('test', 'hello', {
    token: 'secret',
    nested: { apiKey: 'abc', note: 'sk-abcdefghijklmnop' },
    email: 'speaker@example.com',
    error: new Error('boom'),
  })
  logger.info('test', 'world', { requestId: 'r1' })
  await logger.flush()
  assert.equal(logger.child({}).recent()[0].requestId,'r1')
  assert.doesNotMatch(JSON.stringify(logger.recent()),/hello|secret|speaker|boom|nested/)
  const lines = await linesIn(home, 'host-2026-12-14.jsonl')
  assert.equal(lines.length, 2)
  assert.equal(lines[0].level, 'debug')
  assert.equal(lines[0].category, 'test')
  assert.equal(lines[0].message, 'hello')
  assert.equal(lines[0].token, '[redacted]')
  assert.equal(lines[0].nested.apiKey, '[redacted]')
  assert.match(lines[0].nested.note, /redacted/)
  assert.equal(lines[0].email, '[email]')
  assert.equal(lines[0].error.name, 'Error')
  assert.equal(lines[0].error.message, 'boom')
  assert.match(lines[0].error.stack, /boom/)
  assert.equal(lines[1].level, 'info')
  assert.equal(lines[1].requestId, 'r1')
  assert.equal(logger.level(), 'debug')
  assert.equal(logger.path(), join(logDir(home), 'host-2026-12-14.jsonl'))
})

test('低于阈值的日志不写盘，Error 堆栈只在 debug 级别保留', async t => {
  const home = await tempHome(t)
  const logger = createLogger({
    home: () => home,
    level: 'warn',
    now: () => at,
    consoleErrors: false,
  })
  t.after(() => logger.close())
  logger.info('quiet', 'not written')
  logger.warn('loud', 'careful', { error: new Error('warned') })
  logger.error('loud', 'broken', { error: new Error('failed') })
  await logger.flush()
  const lines = await linesIn(home, 'host-2026-12-14.jsonl')
  assert.deepEqual(lines.map(line => line.level), ['warn', 'error'])
  assert.equal(lines[0].error.stack, undefined)
})

test('显式关闭磁盘写入时仍保留内存诊断', async () => {
  const logger = createLogger({ home: () => undefined, level: 'debug', consoleErrors: false })
  logger.info('test', 'dropped')
  await logger.flush()
  assert.equal(logger.path(), undefined)
  assert.equal(logger.recent()[0].category,"test")
  await logger.close()
})

test('单个日志文件超过上限后按代轮转，行数不丢失', async t => {
  const home = await tempHome(t)
  const logger = createLogger({
    home: () => home,
    level: 'info',
    maxBytes: 600,
    now: () => at,
    consoleErrors: false,
  })
  t.after(() => logger.close())
  for (let index = 0; index < 12; index++) logger.info('rotate', 'entry ' + index, { index })
  await logger.flush()
  const names = (await readdir(logDir(home))).filter(name => name.startsWith('host-')).sort()
  assert.ok(names.includes('host-2026-12-14.jsonl'))
  assert.ok(names.includes('host-2026-12-14.1.jsonl'))
  let total = 0
  for (const name of names) {
    const text = await readFile(join(logDir(home), name), 'utf8')
    total += text.split('\n').filter(Boolean).length
  }
  assert.equal(total, 12)
})

test('tag 只返回稳定的短哈希，不暴露原值', () => {
  assert.match(tag('session-a'), /^[a-f0-9]{12}$/)
  assert.equal(tag('session-a'), tag('session-a'))
  assert.notEqual(tag('session-a'), tag('session-b'))
  assert.equal(tag(undefined), undefined)
  assert.equal(tag(''), undefined)
})

test('logs 脚本按时间与轮转代数排序，并按级别、分类和时间过滤', async t => {
  const home = await tempHome(t)
  await mkdir(logDir(home), { recursive: true })
  for (const name of [
    'host-2026-12-13.jsonl',
    'host-2026-12-14.2.jsonl',
    'host-2026-12-14.jsonl',
    'host-2026-12-14.1.jsonl',
    'host-ignore.jsonl',
  ]) await writeFile(join(logDir(home), name), '')
  assert.deepEqual(await listLogFiles(home), [
    'host-2026-12-13.jsonl',
    'host-2026-12-14.2.jsonl',
    'host-2026-12-14.1.jsonl',
    'host-2026-12-14.jsonl',
  ])

  assert.deepEqual(parseLine('{"level":"info"}'), { level: 'info' })
  assert.equal(parseLine('not json'), null)
  const entry = { level: 'info', category: 'speech', at: '2026-12-14T10:00:00.000Z', message: 'ready' }
  assert.equal(matches(entry, { level: 'info' }), true)
  assert.equal(matches(entry, { level: 'warn' }), false)
  assert.equal(matches(entry, { category: 'speech' }), true)
  assert.equal(matches(entry, { category: 'question' }), false)
  assert.equal(matches(entry, { since: '2026-12-14T10:00:01.000Z' }), false)
  const line = formatEntry({ ...entry, note: 'x'.repeat(300) })
  assert.match(line, /speech/)
  assert.match(line, /\.\.\./)
})

test('traced 为回环路由生成请求 ID，失败时返回同一 ID', async () => {
  const calls = []
  const res = {
    headersSent: false,
    setHeader(name, value) { calls.push(['header', name, value]) },
    writeHead(status, headers) { calls.push(['head', status, headers]) },
    end(body) { calls.push(['end', body]) },
  }
  const log = { error(category, message, fields) { calls.push(['error', category, message, fields]) } }
  await traced(async () => { throw new Error('offline') }, { log, category: 'report' })({}, res, {principal:{kind:'owner'}})
  assert.equal(calls[0][0], 'header')
  assert.equal(calls[0][1], 'x-coach-request-id')
  const body = JSON.parse(calls.at(-1)[1])
  assert.equal(body.error, '插件请求失败')
  assert.equal(body.traceId,body.requestId)
  assert.equal(body.code,'REQUEST_FAILED')
  assert.match(body.requestId, /^[a-f0-9-]{36}$/)
  assert.equal(calls.find(call => call[0] === 'error')[1], 'report')
})

test('logs 命令行按级别和分类过滤，--json 保留原始行', async t => {
  const home = await tempHome(t)
  await mkdir(logDir(home), { recursive: true })
  const entries = [
    { at: '2026-12-14T10:00:00.000Z', level: 'info', category: 'speech', message: 'ready', requestId: 'r1' },
    { at: '2026-12-14T10:00:01.000Z', level: 'error', category: 'route', message: 'failed', requestId: 'r2' },
  ]
  await writeFile(join(logDir(home), 'host-2026-12-14.jsonl'), entries.map(entry => JSON.stringify(entry)).join('\n') + '\n')
  const run = promisify(execFile)
  const errorOnly = await run(process.execPath, ['scripts/logs.mjs', '--home', home, '--level', 'error', '--json'])
  assert.equal(errorOnly.stdout.trim(), JSON.stringify(entries[1]))
  const speechOnly = await run(process.execPath, ['scripts/logs.mjs', '--home', home, '--category', 'speech'])
  assert.match(speechOnly.stdout, /ready/)
  assert.doesNotMatch(speechOnly.stdout, /failed/)
  const traceId=crypto.randomUUID()
  const host={...entries[1],category:'studio',traceId,message:'tool failed',session:'123456789abc',code:'INVALID_LAYOUT',pluginVersion:'1.0.0'}
  const metric={...entries[0],category:'performance',traceId}
  await mkdir(logDir(home,true),{recursive:true})
  await writeFile(join(logDir(home,true),'perf-2026-12-14.jsonl'),JSON.stringify(metric))
  await writeFile(join(logDir(home),'host-2026-12-14.jsonl'),JSON.stringify(host))
  const trace=await run(process.execPath,['scripts/logs.mjs','--home',home,'--trace',traceId,'--json'])
  assert.deepEqual(trace.stdout.trim().split('\n').map(line=>JSON.parse(line)),[metric,host])
  const result=await run(process.execPath,['scripts/logs.mjs','--home',home,'--session',host.session,'--code',host.code,'--summary'])
  assert.equal(JSON.parse(result.stdout)[0].errorsByCode.INVALID_LAYOUT,1)
})
