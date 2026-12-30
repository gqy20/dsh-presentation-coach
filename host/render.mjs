/**
 * Host half of `dsh-presentation-coach`: real PowerPoint page rendering.
 *
 * The panel parses the deck in the browser (notes, order, shapes) and can draw a
 * decent fallback itself. For real page fidelity these routes hand the uploaded
 * bytes to the local PowerPoint installation, which exports every slide as PNG,
 * and serve those images back to the page.
 *
 * Safety rules:
 * - The source presentation is never opened for writing: PowerPoint opens a
 *   private temporary copy read-only and without a window.
 * - An already running PowerPoint instance belongs to the user. The export
 *   attaches to it at most, closes only the copy it opened, and never quits an
 *   instance it did not start.
 * - Nothing leaves the machine and no credentials are involved.
 */
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { traced, statusCode } from './request.mjs'

const PREFIX = '/dsh-presentation-coach'
const MAX_UPLOAD_BYTES = 160 * 1024 * 1024
const RENDER_RETENTION_MS = 12 * 60 * 60 * 1000
const EXPORT_WIDTH = 1600

/** @type {Map<string, ReturnType<typeof createRender>>} */
const renders = new Map()

const here = dirname(fileURLToPath(import.meta.url))
const exportScript = resolve(here, '..', 'host', 'export-slides.ps1')

function createRender(id, directory) {
  return {
    id,
    directory,
    createdAt: Date.now(),
    state: 'rendering',
    slideCount: 0,
    width: 0,
    height: 0,
    rendered: 0,
    error: null,
  }
}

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

function powershellPath() {
  const root = process.env.SystemRoot ?? 'C:\\Windows'
  return join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

async function readBody(req, limit) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buffer.byteLength
    if (total > limit) throw new Error(`课件超过 ${Math.round(limit / (1024 * 1024))} MB 上限`)
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

/** Windows PowerShell 5.1 writes `Set-Content -Encoding UTF8` with a BOM. */
function parseJsonText(text) {
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
}

async function refreshRender(render, log) {
  if (render.state !== 'rendering') return
  let resultText
  try {
    resultText = await readFile(join(render.directory, 'result.json'), 'utf8')
  } catch {
    resultText = undefined
  }

  if (resultText !== undefined) {
    try {
      const result = parseJsonText(resultText)
      if (result.ok === true) {
        render.state = 'ready'
        render.slideCount = Number(result.slideCount) || render.slideCount
        render.width = Number(result.width) || render.width
        render.height = Number(result.height) || render.height
        render.rendered = render.slideCount
        log?.info('render', 'export ready', {
          deckId: render.id,
          slideCount: render.slideCount,
          durationMs: Date.now() - render.createdAt,
        })
        return
      }
      render.state = 'failed'
      render.error = typeof result.error === 'string' ? result.error : 'PowerPoint 渲染失败'
      log?.error('render', 'export failed', {
        deckId: render.id,
        durationMs: Date.now() - render.createdAt,
        error: render.error,
      })
      return
    } catch {
      // A partially written result file: keep polling.
    }
  }

  try {
    const files = await readdir(join(render.directory, 'slides'))
    render.rendered = files.filter((name) => name.startsWith('slide-') && name.endsWith('.png')).length
  } catch {
    render.rendered = 0
  }
}

async function sweepExpired(log) {
  const now = Date.now()
  let removed = 0
  for (const [id, render] of renders) {
    if (now - render.createdAt < RENDER_RETENTION_MS) continue
    renders.delete(id)
    removed++
    await rm(render.directory, { recursive: true, force: true }).catch(() => undefined)
  }
  if (removed) log?.debug('render', 'expired renders removed', { count: removed })
}

function startExport(render, log) {
  const child = spawn(
    powershellPath(),
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      exportScript,
      '-Deck',
      join(render.directory, 'deck.pptx'),
      '-OutDir',
      join(render.directory, 'slides'),
      '-Width',
      String(EXPORT_WIDTH),
    ],
    { stdio: 'ignore', windowsHide: true },
  )
  child.on('error', (error) => {
    render.state = 'failed'
    render.error = `无法启动 PowerPoint 导出：${error.message}`
    log?.error('render', 'export process error', { deckId: render.id, error })
  })
  child.on('exit', (code) => {
    if (render.state === 'rendering' && code !== 0) {
      render.state = 'failed'
      render.error = `PowerPoint 导出进程退出（${String(code)}）`
      log?.error('render', 'export process exited', { deckId: render.id, code })
    }
  })
}

/**
 * Register the rendering routes on the host web server.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @returns {() => void} disposer removing every route and temporary directory
 */
export function applyHost(ctx, log) {
  const disposers = []

  disposers.push(
    ctx.webServer.register({
      auth: 'required',
      kind: 'exact',
      path: `${PREFIX}/deck`,
      handler: traced(async (req, res, requestId) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        if (req.method !== 'POST') return reply(res, 405, { error: 'POST only' })

        await sweepExpired(log)
        let bytes
        try {
          bytes = await readBody(req, MAX_UPLOAD_BYTES)
        } catch (error) {
          return reply(res, 413, { error: error instanceof Error ? error.message : String(error) })
        }
        if (bytes.byteLength === 0) return reply(res, 400, { error: 'empty body' })

        const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
        const directory = join(tmpdir(), 'dsh-presentation-coach', id)
        await mkdir(join(directory, 'slides'), { recursive: true })
        await writeFile(join(directory, 'deck.pptx'), bytes)

        const render = createRender(id, directory)
        renders.set(id, render)
        startExport(render, log)
        log?.info('render', 'export started', { requestId, deckId: id, bytes: bytes.byteLength })
        return reply(res, 202, { deckId: id, state: render.state })
      }, { log, category: 'render' }),
    }),
  )

  disposers.push(
    ctx.webServer.register({
      auth: 'required',
      kind: 'exact',
      path: `${PREFIX}/render`,
      handler: traced(async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        const url = new URL(req.url ?? '/', 'http://x')
        const render = renders.get(url.searchParams.get('deckId') ?? '')
        if (render === undefined) return reply(res, 404, { error: 'unknown deck' })
        await refreshRender(render, log)
        return reply(res, 200, {
          state: render.state,
          slideCount: render.slideCount,
          rendered: render.rendered,
          width: render.width,
          height: render.height,
          error: render.error,
        })
      }, { log, category: 'render' }),
    }),
  )

  disposers.push(
    ctx.webServer.register({
      auth: 'required',
      kind: 'prefix',
      path: `${PREFIX}/slide`,
      handler: traced(async (req, res, requestId) => {
        if (!isLoopback(req.socket?.remoteAddress)) {
          res.writeHead(403)
          res.end()
          return
        }
        const url = new URL(req.url ?? '/', 'http://x')
        const render = renders.get(url.searchParams.get('deckId') ?? '')
        const index = Number(url.searchParams.get('index') ?? '0')
        if (render === undefined || !Number.isInteger(index) || index < 1) {
          res.writeHead(404)
          res.end()
          return
        }
        const file = join(render.directory, 'slides', `slide-${index}.png`)
        try {
          const info = await stat(file)
          const bytes = await readFile(file)
          res.writeHead(200, {
            'content-type': 'image/png',
            'cache-control': 'private, max-age=3600',
            'content-length': info.size,
          })
          res.end(bytes)
        } catch (error) {
          log?.debug('render', 'slide missing', { requestId, deckId: render.id, index, error })
          res.writeHead(404)
          res.end()
        }
      }, { log, category: 'render' }),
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
    for (const render of renders.values()) {
      void rm(render.directory, { recursive: true, force: true }).catch(() => undefined)
    }
    renders.clear()
  }
}
