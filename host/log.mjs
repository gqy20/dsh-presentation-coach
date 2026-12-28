/**
 * Host-side JSONL logger.
 *
 * Writes to <DSH_HOME>/talk-lab/logs/host-YYYY-MM-DD.jsonl with a 5 MiB
 * rotation (three generations). Fields are redacted before they reach disk.
 * The client-side report trace remains the user-facing audit trail; this file
 * is for host debugging and must never contain keys or transcripts.
 */
import { createHash } from 'node:crypto'
import { appendFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { redactSecrets } from './redact.mjs'

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 }
const MAX_BYTES = 5 * 1024 * 1024
const DAY_MS = 24 * 60 * 60 * 1000
const FILE_PATTERN = /^host-\d{4}-\d{2}-\d{2}(?:\.\d)?\.jsonl$/

function dateKey(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

/** Short stable tag for session/request identifiers without storing the raw value. */
export function tag(value) {
  if (typeof value !== 'string' || !value) return undefined
  return createHash('sha256').update(value).digest('hex').slice(0, 12)
}

function sanitize(value, threshold, depth = 0) {
  if (value instanceof Error) {
    const out = { name: value.name, message: redactSecrets(value.message, 500) }
    if (threshold <= LEVELS.debug && value.stack) out.stack = redactSecrets(value.stack, 2000)
    return out
  }
  if (typeof value === 'string') return redactSecrets(value, 1000)
  if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.slice(0, 20).map(item => sanitize(item, threshold, depth + 1))
  if (typeof value === 'object') {
    if (depth > 2) return '[object]'
    const out = {}
    for (const [key, item] of Object.entries(value).slice(0, 30)) {
      if (/key|token|secret|password|authorization/i.test(key)) {
        out[key] = '[redacted]'
        continue
      }
      out[key] = sanitize(item, threshold, depth + 1)
    }
    return out
  }
  return String(value)
}

export function createLogger({
  home = () => process.env.DSH_HOME || join(homedir(), '.dsh'),
  level = process.env.COACH_LOG_LEVEL ?? 'info',
  maxBytes = MAX_BYTES,
  retentionDays = 7,
  performance = false,
  sweepIntervalMs = 6 * 60 * 60 * 1000,
  now = () => new Date(),
  consoleErrors = true,
} = {}) {
  const threshold = LEVELS[level] ?? LEVELS.info
  let queue = Promise.resolve()
  let dirReady
  let currentPath
  let currentSize
  let sweepTimer
  let sweptAt = 0
  let sweepScheduled = false

  function dir() {
    return join(home(), 'talk-lab', performance ? 'performance' : 'logs')
  }

  const recent = []
  const sessionTags = new WeakMap()
  function fileFor(date = now()) {
    return join(dir(), `${performance?'perf':'host'}-${dateKey(date)}.jsonl`)
  }

  async function ensureDir() {
    dirReady ??= mkdir(dir(), { recursive: true }).catch(() => {})
    return dirReady
  }

  async function sizeOf(path) {
    try {
      return (await stat(path)).size
    } catch {
      return 0
    }
  }

  async function sweep() {
    if (retentionDays <= 0 || !home()) return
    if (Date.now() - sweptAt < 60 * 60 * 1000) return
    sweptAt = Date.now()
    try {
      const names = await readdir(dir())
      const cutoff = Date.now() - retentionDays * DAY_MS
      for (const name of names) {
        if (!(performance ? /^perf-\d{4}-\d{2}-\d{2}(?:\.\d)?\.jsonl$/ : FILE_PATTERN).test(name)) continue
        const path = join(dir(), name)
        const info = await stat(path).catch(() => undefined)
        if (info && info.mtimeMs < cutoff) await rm(path, { force: true }).catch(() => {})
      }
    } catch {
      // A missing or unreadable directory is not a logging failure.
    }
  }

  function scheduleSweep() {
    if (sweepScheduled || !home()) return
    sweepScheduled = true
    queue = queue.then(sweep).catch(() => {})
    if (retentionDays > 0 && sweepIntervalMs > 0 && !sweepTimer) {
      sweepTimer = setInterval(() => { void sweep() }, sweepIntervalMs)
      sweepTimer.unref?.()
    }
  }

  async function rotate(path) {
    const base = path.replace(/\.jsonl$/, '')
    try {
      await rm(`${base}.3.jsonl`, { force: true })
      for (let index = 2; index >= 1; index--) {
        try {
          await rename(`${base}.${index}.jsonl`, `${base}.${index + 1}.jsonl`)
        } catch {
          // Missing generation.
        }
      }
      await rename(path, `${base}.1.jsonl`)
    } catch {
      // A concurrent reader may hold the file on Windows; keep appending.
    }
  }

  async function prepare(path, bytes) {
    await ensureDir()
    if (currentPath !== path) {
      currentPath = path
      currentSize = await sizeOf(path)
    }
    if (currentSize + bytes > maxBytes && currentSize > 0) {
      await rotate(path)
      currentSize = 0
    }
    currentSize += bytes
  }

  function write(levelName, category, message, fields) {
    if (LEVELS[levelName] < threshold) return
    scheduleSweep()
    const at = now()
    const entry = {
      ...sanitize(fields, threshold),
      at: at.toISOString(),
      level: levelName,
      category,
      message: redactSecrets(message, 500),
    }
    recent.unshift({
      at: entry.at, level: entry.level, category: entry.category,
      operation: performance ? entry.operation : undefined,
      ...(category==='studio'&&{
        tool:['batch','create','preview','audit','elements','export','read','status','edit','propose'].includes(entry.action)?entry.action:undefined,
        ...Object.fromEntries(['validateMs','mediaMs','queueMs','ackMs'].filter(k=>Number.isFinite(entry[k])&&entry[k]>=0).map(k=>[k,entry[k]]))
      }),
      ...(category==='sync'&&{
        stage:typeof entry.stage==='string'&&/^[a-z-]{1,32}$/.test(entry.stage)?entry.stage:undefined,
        method:['GET','PUT','PROPFIND','MKCOL'].includes(entry.method)?entry.method:undefined,
        ...Object.fromEntries(['http','uploaded','downloaded','reused','conflicts','retryAt','bytes'].filter(k=>Number.isFinite(entry[k])).map(k=>[k,entry[k]]))
      }),
      action: ['recorded','rejected','rate limited','started','stopped','completed','failed','ready','finished','forbidden',
        'creation acknowledged','export acknowledged','batch acknowledged','candidate submitted','turn linked','tool rejected',
        'tool failed','tool completed','request failed','context read','pre-step skipped','selection image unavailable','focus'].includes(entry.message) ? entry.message : undefined,
      durationMs: Number.isFinite(entry.durationMs) ? entry.durationMs : undefined,
      success: entry.success === true ? true : entry.success === false ? false : undefined,
      requestId: entry.requestId,
      traceId: typeof entry.traceId==='string' && /^[a-f0-9-]{36}$/.test(entry.traceId) ? entry.traceId : undefined,
      code: typeof entry.code==='string' && /^[A-Z][A-Z0-9_]{1,47}$/.test(entry.code) ? entry.code : undefined,
      page: Number.isInteger(entry.page) ? entry.page : undefined,
    })
    if (category==='studio'&&typeof entry.session==='string'&&/^[a-f0-9]{12}$/.test(entry.session)) sessionTags.set(recent[0],entry.session)
    if (recent.length > 120) recent.pop()
    if (!home()) return
    const line = JSON.stringify(entry) + '\n'
    const bytes = Buffer.byteLength(line)
    queue = queue
      .then(async () => {
        const path = fileFor(at)
        await prepare(path, bytes)
        await appendFile(path, line, 'utf8')
      })
      .catch(error => {
        if (consoleErrors) console.error('[presentation-coach] log write failed:', error instanceof Error ? error.message : error)
      })
    if (levelName === 'error' && consoleErrors) {
      console.error(`[presentation-coach] ${category}: ${entry.message}`)
    }
  }

  function make(bound) {
    return {
      debug: (category, message, fields) => write('debug', category, message, { ...bound, ...fields }),
      info: (category, message, fields) => write('info', category, message, { ...bound, ...fields }),
      warn: (category, message, fields) => write('warn', category, message, { ...bound, ...fields }),
      error: (category, message, fields) => write('error', category, message, { ...bound, ...fields }),
      child: fields => make({ ...bound, ...fields }),
      close: () => {
        if (sweepTimer) clearInterval(sweepTimer)
        sweepTimer = undefined
        return queue
      },
      flush: () => queue,
      path: () => home() ? fileFor() : undefined,
      level: () => level,
      recent: session => session ? recent.filter(row=>sessionTags.get(row)===session) : recent.slice(),
    }
  }

  return make({})
}

export const log = createLogger()
