/**
 * Saved reports and audio for the legacy `<DSH_HOME>/talk-lab` records.
 *
 * The 0.3 workspace stores reports in IndexedDB; these loopback routes keep the
 * old on-disk reports and recordings readable from the current 记录 view.
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ruleSnapshot } from './definitions.mjs'
import { tag } from './log.mjs'
import { traced, statusCode } from './request.mjs'

const PREFIX = '/dsh-presentation-coach'

const AUDIO_MIME = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
  aac: 'audio/aac',
  flac: 'audio/flac',
}

function isLoopback(address) {
  if (typeof address !== 'string') return false
  return address === '::1' || address === '127.0.0.1' || address.startsWith('127.') || address.startsWith('::ffff:127.')
}

function reply(res, status, body, requestId) {
  const id = requestId ?? res.getHeader?.('x-coach-request-id')
  const payload = status >= 400 && body && typeof body === 'object' && id && !('requestId' in body)
    ? { code:statusCode(status), ...body, requestId: id, traceId:id }
    : body
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
    ...(id ? { 'x-coach-request-id': id } : {}),
  })
  res.end(text)
}

async function readJson(req, limit = 4 * 1024 * 1024) {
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

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

function reportsDir() {
  const home = process.env.DSH_HOME ?? process.cwd()
  return join(home, 'talk-lab')
}

export function applyReports(ctx, log) {
  const disposers = []

  disposers.push(
    ctx.webServer.register({
      auth: 'required',
      kind: 'exact',
      path: `${PREFIX}/report`,
      handler: traced(async (req, res, requestId) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        if (req.method !== 'POST') return reply(res, 405, { error: 'POST only' })
        let request
        try {
          request = await readJson(req, 32 * 1024 * 1024)
        } catch (error) {
          return reply(res, 400, { error: error instanceof Error ? error.message : String(error) }, requestId)
        }
        const directory = join(reportsDir(), 'reports')
        await mkdir(directory, { recursive: true })
        // One record per recording session: a later save updates the same file
        // instead of appending a duplicate history entry.
        const rawId = typeof request.sessionId === 'string' ? request.sessionId : ''
        const sessionId = /^[A-Za-z0-9-]{4,64}$/.test(rawId) ? rawId : null
        const file = join(directory, `report-${sessionId ?? `auto-${stamp()}`}.json`)
        const payload = {
          ...request,
          sessionId,
          savedAt: new Date().toISOString(),
          // The session-start snapshot wins; a manual save never re-reads the
          // current settings over an old session.
          rules: request.rules ?? (await ruleSnapshot()),
        }
        await writeFile(file, JSON.stringify(payload, null, 2), 'utf8')
        log?.info('report', 'saved', {
          requestId,
          session: tag(sessionId ?? undefined),
          auto: sessionId === null,
          utterances: Array.isArray(request.utterances) ? request.utterances.length : undefined,
          questions: Array.isArray(request.questions) ? request.questions.length : undefined,
        })
        return reply(res, 200, { file }, requestId)
      }, { log, category: 'report' }),
    }),
  )

  disposers.push(
    ctx.webServer.register({
      auth: 'required',
      kind: 'exact',
      path: `${PREFIX}/sessions`,
      handler: traced(async (req, res, requestId) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' }, requestId)
        const directory = join(reportsDir(), 'reports')
        let names = []
        try {
          names = await readdir(directory)
        } catch {
          names = []
        }
        const sessions = []
        for (const name of names.filter((entry) => entry.startsWith('report-') && entry.endsWith('.json')).slice(-200)) {
          try {
            const text = await readFile(join(directory, name), 'utf8')
            const report = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
            sessions.push({
              id: name,
              savedAt: report.savedAt ?? report.createdAt ?? null,
              deck: report.deck ?? null,
              utterances: Array.isArray(report.utterances) ? report.utterances.length : 0,
              questions: Array.isArray(report.questions) ? report.questions.length : 0,
              audioFile: report.audioFile ?? null,
              rules: report.rules ?? null,
            })
          } catch (error) {
            log?.warn('report', 'unreadable report', { requestId, file: name, error })
          }
        }
        sessions.sort((a, b) => String(b.savedAt ?? '').localeCompare(String(a.savedAt ?? '')))
        log?.debug('report', 'listed', { requestId, count: sessions.length })
        return reply(res, 200, { sessions }, requestId)
      }, { log, category: 'report' }),
    }),
  )

  disposers.push(
    ctx.webServer.register({
      auth: 'required',
      kind: 'prefix',
      path: `${PREFIX}/session`,
      handler: traced(async (req, res, requestId) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' }, requestId)
        const url = new URL(req.url ?? '/', 'http://x')
        const id = url.searchParams.get('id') ?? ''
        if (!/^report-[A-Za-z0-9._-]+\.json$/.test(id)) return reply(res, 400, { error: 'bad id' }, requestId)
        try {
          const text = await readFile(join(reportsDir(), 'reports', id), 'utf8')
          return reply(res, 200, JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text))
        } catch (error) {
          log?.warn('report', 'unknown session', { requestId, file: id, error })
          return reply(res, 404, { error: 'unknown session' }, requestId)
        }
      }, { log, category: 'report' }),
    }),
  )

  disposers.push(
    ctx.webServer.register({
      auth: 'required',
      kind: 'prefix',
      path: `${PREFIX}/audio`,
      handler: traced(async (req, res, requestId) => {
        if (!isLoopback(req.socket?.remoteAddress)) {
          res.writeHead(403)
          res.end()
          return
        }
        const url = new URL(req.url ?? '/', 'http://x')
        const directory = join(reportsDir(), 'audio')

        // A file source keeps the user's own bytes, MIME and extension.
        if (req.method === 'POST') {
          const session = url.searchParams.get('session') ?? ''
          if (!/^[A-Za-z0-9-]{4,64}$/.test(session)) return reply(res, 400, { error: 'bad session' }, requestId)
          const original = url.searchParams.get('name') ?? 'source.wav'
          const match = /\.([A-Za-z0-9]{1,8})$/.exec(original)
          const extension = (match?.[1] ?? 'wav').toLowerCase()
          const stored = `${session}-source.${extension}`
          const chunks = []
          let total = 0
          for await (const chunk of req) {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
            total += buffer.byteLength
            if (total > 160 * 1024 * 1024) {
              log?.warn('report', 'audio rejected', { requestId, reason: 'too large', bytes: total })
              return reply(res, 413, { error: 'audio too large' }, requestId)
            }
            chunks.push(buffer)
          }
          await mkdir(directory, { recursive: true })
          await writeFile(join(directory, stored), Buffer.concat(chunks))
          log?.info('report', 'audio saved', { requestId, session: tag(session), bytes: total, extension })
          return reply(res, 200, {
            audioFile: join(directory, stored),
            name: stored,
            mime: AUDIO_MIME[extension] ?? (req.headers['content-type'] || 'application/octet-stream'),
          }, requestId)
        }

        const name = url.searchParams.get('name') ?? ''
        const base = name.split(/[\\/]/).pop() ?? ''
        if (!/^[A-Za-z0-9._-]+\.(wav|mp3|m4a|ogg|webm|aac|flac)$/i.test(base)) {
          log?.warn('report', 'bad audio name', { requestId })
          res.writeHead(400)
          res.end()
          return
        }
        const extension = base.slice(base.lastIndexOf('.') + 1).toLowerCase()
        try {
          const bytes = await readFile(join(directory, base))
          res.writeHead(200, {
            'content-type': AUDIO_MIME[extension] ?? 'application/octet-stream',
            'cache-control': 'private, max-age=3600',
            'content-length': bytes.byteLength,
          })
          res.end(bytes)
        } catch (error) {
          log?.debug('report', 'audio missing', { requestId, file: base, error })
          res.writeHead(404)
          res.end()
        }
      }, { log, category: 'report' }),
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
