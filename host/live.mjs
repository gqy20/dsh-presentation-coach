/**
 * Host half: live speech bridge for `dsh-presentation-coach`.
 *
 * The browser captures 16 kHz mono PCM and posts it here at real speed. This
 * module owns the only credentialed hop: it opens the Qwen Token Plan realtime
 * WebSocket, forwards audio, and streams partial/final transcript events back
 * over Server-Sent Events. The text model is called separately for one
 * follow-up question and, asynchronously, for a study note.
 *
 * Credentials are read from the live process environment, never returned,
 * never logged, and never sent anywhere except the Qwen endpoints.
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import WebSocket from 'ws'
import { ruleSnapshot, rulesForPrompt } from './definitions.mjs'

const PREFIX = '/dsh-presentation-coach'
const SPEECH_WS = 'wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/realtime'
const CHAT_URL = 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions'
const REALTIME_MODEL = 'qwen-audio-3.0-realtime-plus'
const TEXT_MODEL = 'qwen3.8-max'
const TRANSCRIBE_MODEL = 'gummy-realtime-v1'
const SAMPLE_RATE = 16000
const BYTES_PER_SAMPLE = 2
const BYTES_PER_MS = (SAMPLE_RATE * BYTES_PER_SAMPLE) / 1000

const AUDIO_MIME = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
  aac: 'audio/aac',
  flac: 'audio/flac',
}

/** Prompt revisions are recorded in the report so injected text stays distinguishable from code. */
const PROMPT_VERSION = 'ask-v1'
const STUDY_VERSION = 'study-v1'

const ASK_SYSTEM = [
  '你在一场幻灯片演讲现场旁听。',
  '只针对“已经展示过的页”和“已经讲出来的话”提一个问题，问题要具体、能立刻接话，不要复述原话。',
  '如果现有内容还不足以提出值得问的问题，就不要提问。',
  '只输出一个 JSON 对象，不要代码块、不要解释：',
  '{"ask": true, "question": "……"} 或 {"ask": false}',
].join('\n')

const STUDY_SYSTEM = [
  '你在为演讲者整理研读笔记。',
  '基于给出的课件（页内文字与讲稿）和参考文献正文，写 2-4 条要点，每条 60 字内。',
  '每条必须带 quote：从来源正文中逐字复制的原文片段，不少于 10 个字；以及 source：来源标识。',
  'source 只能是“页 N”（N 为课件页码）或文献文件名（例如 ref.md）。',
  '找不到能逐字复制的原文时，返回空 points 数组，不要改写、不要编造。',
  '只输出一个 JSON 对象，不要代码块：',
  '{"points": [{"text": "……", "quote": "原文片段", "source": "页 13"}]}',
].join('\n')

const sessions = new Map()
const studies = new Map()
/** Sessions that already stopped; their run log still serves late ask/study results. */
const finished = new Map()

function findSession(id) {
  if (typeof id === 'string' && id.length > 0) {
    return sessions.get(id) ?? finished.get(id)
  }
  return undefined
}

function pruneFinished() {
  const cutoff = Date.now() - 6 * 60 * 60 * 1000
  for (const [id, session] of finished) {
    if (session.startedAt < cutoff) finished.delete(id)
  }
}

function credential() {
  for (const name of ['QIANWEN_API_KEY', 'DASHSCOPE_API_KEY']) {
    const value = process.env[name]
    if (typeof value === 'string' && value.trim().length > 0) return { name, key: value.trim() }
  }
  return undefined
}

function isLoopback(address) {
  if (typeof address !== 'string') return false
  return address === '::1' || address === '127.0.0.1' || address.startsWith('127.') || address.startsWith('::ffff:127.')
}

function reply(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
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

function send(session, payload) {
  const frame = `data: ${JSON.stringify(payload)}\n\n`
  for (const res of session.clients) {
    try {
      res.write(frame)
    } catch {
      session.clients.delete(res)
    }
  }
  session.log.push({ at: Date.now() - session.startedAt, kind: payload.type, detail: payload })
  if (session.log.length > 2000) session.log.splice(0, 500)
}

function toBase64(buffer) {
  return Buffer.from(buffer).toString('base64')
}

/**
 * Execute one business hook: snapshot the rules in force now, keep the entry on
 * the session, and surface it on the live stream for the 过程 tab. Editing rules
 * later never rewrites an entry already appended here.
 */
async function appendLog(session, hook, detail, result) {
  const entry = {
    at: Date.now() - session.startedAt,
    hook,
    page: detail?.page ?? null,
    startMs: detail?.startMs ?? null,
    rules: await ruleSnapshot(),
    detail: detail ?? null,
    result: result ?? null,
  }
  session.runLog.push(entry)
  if (session.runLog.length > 500) session.runLog.shift()
  send(session, { type: 'log', entry })
  return entry
}

function refsDir() {
  const home = process.env.DSH_HOME ?? process.cwd()
  return join(home, 'talk-lab', 'refs')
}

async function listRefs() {
  const directory = refsDir()
  let names = []
  try {
    names = await readdir(directory)
  } catch {
    return []
  }
  return names
    .filter((name) => name.endsWith('.md'))
    .map((name) => ({ name, title: name.replace(/\.md$/, '') }))
}

async function readRef(name) {
  if (typeof name !== 'string' || !/^[^\\/:*?"<>|]+\.md$/.test(name)) return undefined
  try {
    return await readFile(join(refsDir(), name), 'utf8')
  } catch {
    return undefined
  }
}

function normalize(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * Verify one study point against its declared source. Only a verbatim quote in
 * an existing source survives; everything else is dropped and recorded.
 */
function verifyPoint(point, deckSlides, refTexts) {
  const quote = normalize(point?.quote)
  const source = normalize(point?.source)
  if (quote.length < 6 || source.length === 0) return { ok: false, reason: 'quote-or-source-missing' }

  const pageMatch = /^页\s*(\d+)$/.exec(source)
  if (pageMatch !== null) {
    const index = Number(pageMatch[1]) - 1
    const slide = Array.isArray(deckSlides) ? deckSlides[index] : undefined
    if (slide === undefined) return { ok: false, reason: 'page-missing' }
    const haystack = normalize(`${slide.title ?? ''}\n${slide.notes ?? ''}`)
    return haystack.includes(quote)
      ? { ok: true, text: `${point.text}`, quote, source, page: index + 1 }
      : { ok: false, reason: 'quote-not-found' }
  }

  const ref = refTexts.find((entry) => entry.name === source || entry.title === source)
  if (ref === undefined) return { ok: false, reason: 'ref-missing' }
  return normalize(ref.text).includes(quote)
    ? { ok: true, text: `${point.text}`, quote, source: ref.name, page: null }
    : { ok: false, reason: 'quote-not-found' }
}

function pcmDurationMs(session) {
  return Math.round(session.sentBytes / BYTES_PER_MS)
}

function connect(session) {
  const found = credential()
  if (found === undefined) {
    session.state = 'failed'
    send(session, { type: 'error', message: '宿主没有 QIANWEN_API_KEY 或 DASHSCOPE_API_KEY' })
    return
  }

  const url = `${SPEECH_WS}?model=${encodeURIComponent(REALTIME_MODEL)}`
  let socket
  try {
    // `ws` takes authentication as its standard constructor options; the
    // WHATWG WebSocket built into the Host runtime cannot carry these headers.
    socket = new WebSocket(url, {
      headers: { authorization: `Bearer ${found.key}`, 'openai-beta': 'realtime=v1' },
    })
  } catch (error) {
    session.state = 'failed'
    send(session, { type: 'error', message: `无法建立语音连接：${error instanceof Error ? error.message : String(error)}` })
    return
  }

  session.socket = socket
  session.credentialName = found.name

  socket.on('open', () => {
    socket.send(
      JSON.stringify({
        type: 'session.update',
        session: {
          modalities: ['text'],
          input_audio_format: 'pcm',
          input_audio_transcription: { model: TRANSCRIBE_MODEL },
          turn_detection: {
            type: 'server_vad',
            threshold: 0.5,
            prefix_padding_ms: 300,
            silence_duration_ms: 600,
          },
        },
      }),
    )
  })

  socket.on('message', (data) => {
    let payload
    try {
      payload = JSON.parse(typeof data === 'string' ? data : data.toString('utf8'))
    } catch {
      return
    }
    session.lastEventAt = Date.now()
    handleEvent(session, payload)
  })

  socket.on('error', () => {
    if (session.state === 'closed') return
    session.state = 'failed'
    send(session, { type: 'error', message: '语音连接出错' })
  })

  socket.on('close', () => {
    if (session.state === 'live') send(session, { type: 'closed' })
    session.state = session.state === 'failed' ? 'failed' : 'closed'
  })
}

/** Page shown at a given audio offset, from the page-turn history. */
function pageAtOffset(session, ms) {
  let page = session.page
  for (const entry of session.pageHistory) {
    if (entry.atMs > ms) break
    page = entry.page
  }
  return page
}

function bytesToMs(bytes) {
  return Math.round(bytes / BYTES_PER_MS)
}

function handleEvent(session, payload) {
  const type = payload?.type
  if (typeof type !== 'string') return
  session.lastEventAt = Date.now()

  switch (type) {
    case 'session.updated': {
      session.state = 'live'
      send(session, { type: 'ready', model: REALTIME_MODEL })
      for (const chunk of session.queue.splice(0)) session.socket?.send(chunk)
      return
    }
    case 'input_audio_buffer.speech_started': {
      // The service reports where speech actually starts in the stream; that
      // offset is the replay anchor, not the moment this event arrived.
      const audioStart = Number(payload.audio_start_ms)
      session.speechStartMs = Number.isFinite(audioStart) ? audioStart : bytesToMs(session.sentBytes)
      session.speechStartBytes = session.sentBytes
      session.activeSpeech = true
      return
    }
    case 'input_audio_buffer.speech_stopped': {
      const audioEnd = Number(payload.audio_end_ms)
      session.speechStopMs = Number.isFinite(audioEnd) ? audioEnd : bytesToMs(session.sentBytes)
      session.speechStopBytes = session.sentBytes
      session.activeSpeech = false
      return
    }
    case 'conversation.item.input_audio_transcription.delta': {
      const itemId = String(payload.item_id ?? 'stream')
      // Real Qwen deltas are cumulative snapshots: `text` plus the pending
      // `stash`. A `delta` field is accepted for compatibility.
      const next =
        typeof payload.delta === 'string'
          ? `${session.partialText.get(itemId) ?? ''}${payload.delta}`
          : `${typeof payload.text === 'string' ? payload.text : ''}${typeof payload.stash === 'string' ? payload.stash : ''}`
      if (next.length === 0) return
      session.partialText.set(itemId, next)
      const startMs = session.speechStartMs ?? bytesToMs(session.sentBytes)
      send(session, {
        type: 'partial',
        itemId,
        text: next,
        page: pageAtOffset(session, startMs),
        startMs,
      })
      return
    }
    case 'conversation.item.input_audio_transcription.completed': {
      const text = (typeof payload.transcript === 'string' ? payload.transcript : '').trim()
      const itemId = String(payload.item_id ?? `item-${session.sentBytes}`)
      const startMs = Math.max(0, (session.speechStartMs ?? bytesToMs(session.speechStartBytes ?? session.sentBytes)) - 150)
      const endMs = session.speechStopMs ?? bytesToMs(session.speechStopBytes ?? session.sentBytes)
      session.partialText.delete(itemId)
      session.speechStartMs = undefined
      session.speechStopMs = undefined
      session.speechStartBytes = undefined
      session.speechStopBytes = undefined
      session.finals += 1
      if (text.length === 0) {
        send(session, { type: 'drop', itemId })
        return
      }
      const page = pageAtOffset(session, startMs)
      send(session, { type: 'final', itemId, text, page, startMs, endMs })
      void appendLog(
        session,
        'utterance.finalized',
        { page, startMs, text },
        { chars: text.length, page },
      )
      return
    }
    case 'conversation.item.input_audio_transcription.failed': {
      send(session, { type: 'error', message: '这一句没有识别出来' })
      return
    }
    case 'error': {
      const message = payload?.error?.message ?? '语音服务返回错误'
      send(session, { type: 'error', message: String(message) })
      return
    }
    default:
      return
  }
}

function closeSession(session) {
  session.state = 'closed'
  try {
    session.socket?.close()
  } catch {
    // Already closed.
  }
  for (const res of session.clients) {
    try {
      res.end()
    } catch {
      // Client already gone.
    }
  }
  session.clients.clear()
}

function wavHeader(byteLength) {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + byteLength, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(SAMPLE_RATE, 24)
  header.writeUInt32LE(SAMPLE_RATE * BYTES_PER_SAMPLE, 28)
  header.writeUInt16LE(BYTES_PER_SAMPLE, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(byteLength, 40)
  return header
}

async function persistAudio(session) {
  const directory = join(reportsDir(), 'audio')
  await mkdir(directory, { recursive: true })
  const body = Buffer.concat(session.pcm)
  const file = join(directory, `${stamp()}-${session.id}.wav`)
  await writeFile(file, Buffer.concat([wavHeader(body.byteLength), body]))
  session.audioFile = file
  return { file, bytes: body.byteLength, durationMs: pcmDurationMs(session) }
}

async function chat(messages, options = {}) {
  const found = credential()
  if (found === undefined) throw new Error('宿主没有 QIANWEN_API_KEY 或 DASHSCOPE_API_KEY')
  const maxTokens = Number.isInteger(options.maxTokens) ? options.maxTokens : 180
  const timeoutMs = Number.isInteger(options.timeoutMs) ? options.timeoutMs : 15000
  const response = await fetch(CHAT_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${found.key}`,
    },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model: TEXT_MODEL,
      messages,
      temperature: 0.4,
      enable_thinking: false,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' },
    }),
  })
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(`文字模型返回 ${response.status}${text.length > 0 ? `：${text.slice(0, 200)}` : ''}`)
  }
  const body = await response.json()
  const content = body?.choices?.[0]?.message?.content
  return typeof content === 'string' ? content : ''
}

function parseJsonLoose(text) {
  const trimmed = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1))
      } catch {
        return undefined
      }
    }
    return undefined
  }
}

function buildAskMessages(request) {
  const transcript = Array.isArray(request.transcript) ? request.transcript : []
  const lines = transcript
    .map((line, index) => `#${index + 1} [页 ${line.page}] ${line.text}`)
    .join('\n')
  return [
    { role: 'system', content: ASK_SYSTEM },
    {
      role: 'user',
      content: [
        `当前停在：第 ${request.page} 页${request.pageTitle ? `（${request.pageTitle}）` : ''}`,
        `这一页的讲稿：`,
        String(request.notes ?? '').slice(0, 1200) || '（无讲稿）',
        `现场原话（按时间）：`,
        lines.slice(-4000) || '（还没有原话）',
      ].join('\n'),
    },
  ]
}

function buildStudyMessages(request) {
  const slides = Array.isArray(request.deckSlides) ? request.deckSlides : []
  const deckText = slides
    .map((slide) => `[页 ${slide.page}] ${slide.title ?? ''}\n${String(slide.notes ?? '').slice(0, 900)}`)
    .join('\n\n')
    .slice(0, 24000)
  const refTexts = Array.isArray(request.refTexts) ? request.refTexts : []
  const refsText = refTexts
    .map((ref) => `[文献 ${ref.name}]\n${String(ref.text).slice(0, 8000)}`)
    .join('\n\n')
    .slice(0, 24000)
  return [
    { role: 'system', content: STUDY_SYSTEM },
    {
      role: 'user',
      content: [
        `刚提出的追问：${request.question}`,
        '课件（整份，含页内文字与讲稿）：',
        deckText.length > 0 ? deckText : '（空）',
        '本场选中的参考文献：',
        refsText.length > 0 ? refsText : '（未选文献）',
      ].join('\n'),
    },
  ]
}

export function applyLive(ctx) {
  const disposers = []

  disposers.push(
    ctx.webServer.register({
      kind: 'exact',
      path: `${PREFIX}/live/start`,
      handler: async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        let body
        try {
          body = await readJson(req)
        } catch (error) {
          return reply(res, 400, { error: error instanceof Error ? error.message : String(error) })
        }
        const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
        const session = {
          id,
          deckId: typeof body.deckId === 'string' ? body.deckId : undefined,
          fileName: typeof body.fileName === 'string' ? body.fileName : '',
          page: Number(body.page) || 1,
          state: 'connecting',
          sentBytes: 0,
          pcm: [],
          queue: [],
          clients: new Set(),
          log: [],
          runLog: [],
          startedAt: Date.now(),
          // The snapshot this session saves with; later edits never rewrite it.
          rulesAtStart: await ruleSnapshot(),
          partialText: new Map(),
          pageHistory: [],
          finals: 0,
          activeSpeech: false,
          lastEventAt: Date.now(),
        }
        sessions.set(id, session)
        session.pageHistory.push({ atMs: 0, page: session.page })
        connect(session)
        return reply(res, 202, { sessionId: id, credential: session.credentialName ?? null })
      },
    }),
  )

  disposers.push(
    ctx.webServer.register({
      kind: 'prefix',
      path: `${PREFIX}/live/audio`,
      handler: async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress)) {
          res.writeHead(403)
          res.end()
          return
        }
        const url = new URL(req.url ?? '/', 'http://x')
        const session = sessions.get(url.searchParams.get('session') ?? '')
        if (session === undefined) {
          res.writeHead(404)
          res.end()
          return
        }
        const page = Number(url.searchParams.get('page') ?? '')
        if (Number.isInteger(page) && page > 0 && page !== session.page) {
          session.page = page
          session.pageHistory.push({ atMs: bytesToMs(session.sentBytes), page })
        }

        const chunks = []
        for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        const pcm = Buffer.concat(chunks)
        if (pcm.byteLength === 0) {
          res.writeHead(204)
          res.end()
          return
        }

        session.pcm.push(pcm)
        session.sentBytes += pcm.byteLength
        const frame = JSON.stringify({ type: 'input_audio_buffer.append', audio: toBase64(pcm) })
        if (session.state === 'live' && session.socket !== undefined) {
          try {
            session.socket.send(frame)
          } catch {
            // The socket closed; the stop handler reports it.
          }
        } else {
          session.queue.push(frame)
          if (session.queue.length > 600) session.queue.splice(0, 300)
        }
        res.writeHead(204)
        res.end()
      },
    }),
  )

  disposers.push(
    ctx.webServer.register({
      kind: 'prefix',
      path: `${PREFIX}/live/events`,
      handler: async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress)) {
          res.writeHead(403)
          res.end()
          return
        }
        const url = new URL(req.url ?? '/', 'http://x')
        const session = sessions.get(url.searchParams.get('session') ?? '')
        if (session === undefined) {
          res.writeHead(404)
          res.end()
          return
        }
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        })
        res.write(`retry: 1000\n\n`)
        session.clients.add(res)
        if (session.state === 'live') {
          res.write(`data: ${JSON.stringify({ type: 'ready' })}\n\n`)
        } else if (session.state === 'failed') {
          res.write(`data: ${JSON.stringify({ type: 'error', message: '语音连接已失败' })}\n\n`)
        }
        req.on('close', () => session.clients.delete(res))
      },
    }),
  )

  disposers.push(
    ctx.webServer.register({
      kind: 'prefix',
      path: `${PREFIX}/live/stop`,
      handler: async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        const url = new URL(req.url ?? '/', 'http://x')
        const session = sessions.get(url.searchParams.get('session') ?? '')
        if (session === undefined) return reply(res, 404, { error: 'unknown session' })

        // Append trailing silence so server VAD closes the last sentence, then
        // wait for its final transcription before finishing.
        if (session.socket !== undefined && session.state === 'live') {
          const silence = Buffer.alloc(Math.round(SAMPLE_RATE * BYTES_PER_SAMPLE * 1.6))
          try {
            session.socket.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: toBase64(silence) }))
          } catch {
            // Already closed.
          }
          const deadline = Date.now() + 5000
          const before = session.finals
          while (Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 120))
            if (!session.activeSpeech && session.finals > before) break
            if (!session.activeSpeech && Date.now() - session.lastEventAt > 1200) break
          }
          try {
            session.socket.send(JSON.stringify({ type: 'input_audio_buffer.commit' }))
          } catch {
            // Nothing to commit.
          }
        }

        const audio = await persistAudio(session).catch(() => undefined)
        const summary = {
          sessionId: session.id,
          credential: session.credentialName ?? null,
          durationMs: pcmDurationMs(session),
          audioFile: audio?.file ?? null,
          rules: session.rulesAtStart ?? null,
          log: session.log,
        }
        setTimeout(() => closeSession(session), 500)
        sessions.delete(session.id)
        finished.set(session.id, session)
        pruneFinished()
        return reply(res, 200, summary)
      },
    }),
  )

  disposers.push(
    ctx.webServer.register({
      kind: 'exact',
      path: `${PREFIX}/ask`,
      handler: async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        if (req.method !== 'POST') return reply(res, 405, { error: 'POST only' })
        let request
        try {
          request = await readJson(req)
        } catch (error) {
          return reply(res, 400, { error: error instanceof Error ? error.message : String(error) })
        }
        const rulesText = await rulesForPrompt()
        const messages = [
          ...buildAskMessages(request),
          { role: 'system', content: `本场规则（设置页同源）：\n${rulesText}` },
        ]
        let content = ''
        try {
          content = await chat(messages, { maxTokens: 180, timeoutMs: 15000 })
        } catch (error) {
          return reply(res, 200, {
            ask: false,
            question: null,
            error: error instanceof Error ? error.message : String(error),
            injected: messages,
            code: PROMPT_VERSION,
          })
        }
        const parsed = parseJsonLoose(content)
        const ask = parsed?.ask === true && typeof parsed.question === 'string' && parsed.question.trim().length > 0
        const question = ask ? String(parsed.question).trim() : null
        const activeSession = findSession(request.sessionId) ?? [...sessions.values()].at(-1)
        const producedLogs = []
        if (activeSession !== undefined) {
          producedLogs.push(
            await appendLog(
              activeSession,
              'question.asked',
              { page: Number(request.page) || null, startMs: null },
              { ask: question !== null, question },
            ),
          )
        }
        let studyId = null
        if (question !== null) {
          studyId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
          studies.set(studyId, { state: 'running', points: [], insufficient: false, error: null })
          // Started but not awaited: the audio path never waits for the study.
          void (async () => {
            const names = Array.isArray(request.refs) ? request.refs : []
            const refTexts = []
            for (const name of names) {
              const text = await readRef(name)
              if (text !== undefined) refTexts.push({ name, title: name.replace(/\.md$/, ''), text })
            }
            if (activeSession !== undefined) {
              void appendLog(
                activeSession,
                'study.started',
                { page: Number(request.page) || null, startMs: null },
                { refs: refTexts.map((ref) => ref.name), slides: Array.isArray(request.deckSlides) ? request.deckSlides.length : 0 },
              )
            }
            const studyMessages = buildStudyMessages({ ...request, question, refTexts })
            try {
              const raw = await chat(studyMessages, { maxTokens: 700, timeoutMs: 40000 })
              const body = parseJsonLoose(raw)
              const candidates = Array.isArray(body?.points) ? body.points : []
              const checked = []
              const dropped = []
              for (const candidate of candidates) {
                if (typeof candidate?.text !== 'string' || candidate.text.trim().length === 0) continue
                const verdict = verifyPoint(candidate, request.deckSlides, refTexts)
                if (verdict.ok === true) {
                  checked.push({ text: verdict.text, quote: verdict.quote, source: verdict.source, page: verdict.page })
                } else {
                  dropped.push({ reason: verdict.reason, source: String(candidate?.source ?? '') })
                }
              }
              const producedLogs = []
              if (activeSession !== undefined) {
                producedLogs.push(
                  await appendLog(
                    activeSession,
                    'citation.checked',
                    { page: Number(request.page) || null, startMs: null },
                    { verified: checked.length, dropped: dropped.length },
                  ),
                )
                producedLogs.push(
                  await appendLog(
                    activeSession,
                    'study.completed',
                    { page: Number(request.page) || null, startMs: null },
                    { points: checked.length, insufficient: checked.length === 0 },
                  ),
                )
              }
              studies.set(studyId, {
                state: 'ready',
                points: checked,
                insufficient: checked.length === 0,
                dropped,
                error: null,
                injected: studyMessages,
                code: STUDY_VERSION,
                logs: producedLogs,
              })
            } catch (error) {
              studies.set(studyId, {
                state: 'failed',
                points: [],
                insufficient: false,
                error: error instanceof Error ? error.message : String(error),
                injected: studyMessages,
                code: STUDY_VERSION,
              })
            }
          })()
        }
        return reply(res, 200, {
          ask: question !== null,
          question,
          studyId,
          raw: content.slice(0, 2000),
          injected: messages,
          code: PROMPT_VERSION,
          logs: producedLogs,
        })
      },
    }),
  )

  disposers.push(
    ctx.webServer.register({
      kind: 'exact',
      path: `${PREFIX}/study`,
      handler: async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        const url = new URL(req.url ?? '/', 'http://x')
        const study = studies.get(url.searchParams.get('id') ?? '')
        if (study === undefined) return reply(res, 404, { error: 'unknown study' })
        return reply(res, 200, study)
      },
    }),
  )

  disposers.push(
    ctx.webServer.register({
      kind: 'exact',
      path: `${PREFIX}/report`,
      handler: async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        if (req.method !== 'POST') return reply(res, 405, { error: 'POST only' })
        let request
        try {
          request = await readJson(req, 32 * 1024 * 1024)
        } catch (error) {
          return reply(res, 400, { error: error instanceof Error ? error.message : String(error) })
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
        return reply(res, 200, { file })
      },
    }),
  )

  disposers.push(
    ctx.webServer.register({
      kind: 'exact',
      path: `${PREFIX}/sessions`,
      handler: async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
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
          } catch {
            // Skip an unreadable report.
          }
        }
        sessions.sort((a, b) => String(b.savedAt ?? '').localeCompare(String(a.savedAt ?? '')))
        return reply(res, 200, { sessions })
      },
    }),
  )

  disposers.push(
    ctx.webServer.register({
      kind: 'prefix',
      path: `${PREFIX}/session`,
      handler: async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { error: 'loopback only' })
        const url = new URL(req.url ?? '/', 'http://x')
        const id = url.searchParams.get('id') ?? ''
        if (!/^report-[A-Za-z0-9._-]+\.json$/.test(id)) return reply(res, 400, { error: 'bad id' })
        try {
          const text = await readFile(join(reportsDir(), 'reports', id), 'utf8')
          return reply(res, 200, JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text))
        } catch {
          return reply(res, 404, { error: 'unknown session' })
        }
      },
    }),
  )

  disposers.push(
    ctx.webServer.register({
      kind: 'prefix',
      path: `${PREFIX}/audio`,
      handler: async (req, res) => {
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
          if (!/^[A-Za-z0-9-]{4,64}$/.test(session)) return reply(res, 400, { error: 'bad session' })
          const original = url.searchParams.get('name') ?? 'source.wav'
          const match = /\.([A-Za-z0-9]{1,8})$/.exec(original)
          const extension = (match?.[1] ?? 'wav').toLowerCase()
          const stored = `${session}-source.${extension}`
          const chunks = []
          let total = 0
          for await (const chunk of req) {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
            total += buffer.byteLength
            if (total > 160 * 1024 * 1024) return reply(res, 413, { error: 'audio too large' })
            chunks.push(buffer)
          }
          await mkdir(directory, { recursive: true })
          await writeFile(join(directory, stored), Buffer.concat(chunks))
          return reply(res, 200, {
            audioFile: join(directory, stored),
            name: stored,
            mime: AUDIO_MIME[extension] ?? (req.headers['content-type'] || 'application/octet-stream'),
          })
        }

        const name = url.searchParams.get('name') ?? ''
        const base = name.split(/[\\/]/).pop() ?? ''
        if (!/^[A-Za-z0-9._-]+\.(wav|mp3|m4a|ogg|webm|aac|flac)$/i.test(base)) {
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
        } catch {
          res.writeHead(404)
          res.end()
        }
      },
    }),
  )

  return () => {
    for (const session of sessions.values()) closeSession(session)
    sessions.clear()
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // Route already gone.
      }
    }
  }
}
