/**
 * One definition set for both the settings page and the runtime.
 *
 * `AGENTS.md` is the project convention, `definitions.json` is the shipped
 * default (rules, hooks, citation checks, prompts), and `<DSH_HOME>/talk-lab/rules.json`
 * holds the speaker's edits. `definitions.json` is generated from `prompts/*.yaml`
 * by `scripts/build-prompts.mjs`; the settings dialog renders exactly what the
 * runtime reads, nothing is duplicated in code.
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { traced, statusCode } from './request.mjs'

const PREFIX = '/dsh-presentation-coach'
const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..')

let cached
let cachedAt = 0
const CACHE_MS = 500

function isLoopback(address) {
  if (typeof address !== 'string') return false
  return address === '::1' || address === '127.0.0.1' || address.startsWith('127.') || address.startsWith('::ffff:127.')
}

function reply(res, status, body) {
  const requestId = res.getHeader?.('x-coach-request-id')
  const payload = status >= 400 && body && typeof body === 'object' && requestId && !('requestId' in body)
    ? { code:statusCode(status), ...body, requestId, traceId:requestId }
    : body
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

async function readJson(req, limit = 1024 * 1024) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buffer.byteLength
    if (total > limit) throw new Error('payload too large')
    chunks.push(buffer)
  }
  if (total === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function overridePath() {
  const home = process.env.DSH_HOME ?? process.cwd()
  return join(home, 'talk-lab', 'rules.json')
}

async function readOptional(path, parse) {
  try {
    const text = await readFile(path, 'utf8')
    return parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
  } catch {
    return undefined
  }
}

/**
 * Load the effective definitions: shipped defaults merged with the speaker's
 * saved rule values.
 * @returns {Promise<{conventions: string, rules: Array, hooks: Array, citations: Array, source: string}>}
 */
export async function loadDefinitions() {
  const now = Date.now()
  if (cached !== undefined && now - cachedAt < CACHE_MS) return cached

  const conventions = (await readOptional(join(packageRoot, 'AGENTS.md'), (text) => text)) ?? ''
  const definitionText = await readOptional(join(packageRoot, 'definitions.json'), (text) => text)
  const base = definitionText === undefined ? { rules: [], hooks: [], citations: [] } : JSON.parse(definitionText)
  const override = (await readOptional(overridePath(), (text) => JSON.parse(text))) ?? { values: {} }
  const values = override?.values ?? {}

  const rules = (Array.isArray(base.rules) ? base.rules : []).map((rule) => ({
    ...rule,
    value: Object.prototype.hasOwnProperty.call(values, rule.key) ? String(values[rule.key]) : String(rule.value ?? ''),
    edited: Object.prototype.hasOwnProperty.call(values, rule.key),
  }))

  cached = {
    conventions,
    rules,
    hooks: Array.isArray(base.hooks) ? base.hooks : [],
    citations: Array.isArray(base.citations) ? base.citations : [],
    source: { package: packageRoot, override: overridePath() },
  }
  cachedAt = now
  return cached
}

/** Immutable per-event snapshot, written into every run-log entry. */
export async function ruleSnapshot() {
  const definitions = await loadDefinitions()
  const snapshot = {}
  for (const rule of definitions.rules) snapshot[rule.key] = rule.value
  return snapshot
}

export function applyDefinitions(ctx, log) {
  const disposers = []

  disposers.push(
    ctx.webServer.register({
      auth: 'required',
      kind: 'exact',
      path: `${PREFIX}/definitions`,
      handler: traced(async (req, res, requestId) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        const definitions = await loadDefinitions()
        log?.debug('rules', 'definitions read', { requestId, rules: definitions.rules.length })
        return reply(res, 200, { ...definitions, ruleSnapshot: await ruleSnapshot() })
      }, { log, category: 'rules' }),
    }),
  )

  disposers.push(
    ctx.webServer.register({
      auth: 'required',
      kind: 'exact',
      path: `${PREFIX}/rules`,
      handler: traced(async (req, res, requestId) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        if (req.method === 'GET') {
          return reply(res, 200, { rules: (await loadDefinitions()).rules })
        }
        if (req.method !== 'POST') return reply(res, 405, { error: 'GET or POST' })
        let body
        try {
          body = await readJson(req)
        } catch (error) {
          return reply(res, 400, { error: error instanceof Error ? error.message : String(error) })
        }
        const incoming = Array.isArray(body?.values) ? body.values : []
        const values = {}
        for (const entry of incoming) {
          if (typeof entry?.key === 'string' && entry.key.length > 0) values[entry.key] = String(entry.value ?? '')
        }
        const target = overridePath()
        await mkdir(dirname(target), { recursive: true })
        await writeFile(target, JSON.stringify({ version: 1, values }, null, 2), 'utf8')
        cached = undefined
        cachedAt = 0
        log?.info('rules', 'saved', { requestId, count: Object.keys(values).length })
        return reply(res, 200, { rules: (await loadDefinitions()).rules })
      }, { log, category: 'rules' }),
    }),
  )

  disposers.push(
    ctx.webServer.register({
      auth: 'required',
      kind: 'exact',
      path: `${PREFIX}/refs`,
      handler: traced(async (req, res, requestId) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        const directory = join(dirname(overridePath()), 'refs')
        if (req.method === 'GET') {
          const requested = new URL(req.url ?? '/', 'http://x').searchParams.get('name')
          if (requested !== null) {
            const base = requested.split(/[\\/]/).pop() ?? ''
            if (!/^[^\\/:*?"<>|]+\.md$/.test(base)) return reply(res, 400, { error: 'bad name' })
            try {
              const text = await readFile(join(directory, base), 'utf8')
              return reply(res, 200, {
                name: base,
                text: text.charCodeAt(0) === 0xfeff ? text.slice(1) : text,
              })
            } catch (error) {
              log?.warn('rules', 'reference read failed', { requestId, file: base, error })
              return reply(res, 404, { error: 'unknown reference' })
            }
          }
          let names = []
          try {
            names = await readdir(directory)
          } catch {
            names = []
          }
          return reply(res, 200, {
            refs: names
              .filter((name) => name.endsWith('.md'))
              .map((name) => ({ name, title: name.replace(/\.md$/, '') })),
          })
        }
        if (req.method !== 'POST') return reply(res, 405, { error: 'GET or POST' })
        let body
        try {
          body = await readJson(req, 16 * 1024 * 1024)
        } catch (error) {
          return reply(res, 400, { error: error instanceof Error ? error.message : String(error) })
        }
        const raw = typeof body?.name === 'string' ? body.name : ''
        const safe = raw.replace(/[\\/:*?"<>|]/g, '-').trim()
        if (safe.length === 0) return reply(res, 400, { error: 'missing name' })
        const name = safe.endsWith('.md') ? safe : `${safe}.md`
        await mkdir(directory, { recursive: true })
        await writeFile(join(directory, name), String(body?.text ?? ''), 'utf8')
        log?.info('rules', 'reference saved', { requestId, file: name, bytes: Buffer.byteLength(String(body?.text ?? '')) })
        let names = []
        try {
          names = await readdir(directory)
        } catch {
          names = [name]
        }
        return reply(res, 200, {
          refs: names
            .filter((entry) => entry.endsWith('.md'))
            .map((entry) => ({ name: entry, title: entry.replace(/\.md$/, '') })),
        })
      }, { log, category: 'rules' }),
    }),
  )

  return () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // Route already gone.
      }
    }
  }
}
