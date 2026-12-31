import {capabilities} from './capabilities'
import {cloudConfig,cloudSync} from './cloud'
import {archiveDisk,compress} from './archive-disk'
import {projectDisk} from './project-disk'
import { SlideBridge, type ConversationHost } from '../studio/agent'
import {CoachError} from '../issues'
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname,join,isAbsolute } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { convertSlides } from './powerpoint'
import {checkKeynote,checkPowerPoint} from './powerpoint-check'
import { questionLimit } from './definitions'
import WebSocket from 'ws'
import { evaluate, validateSources } from './evidence'
import { askWithAgent, investigate, reviewWithAgent, type Native, type Study } from './agent'
import { sessionUsage,type ProjectionService } from './usage'
import {sessionAnalysis} from './call-analysis'
import {performanceHistory} from './performance-history'

export const name = 'dsh-presentation-coach'
export const inject = ['webServer','credentials','agents','tools','agentDefaultModel']
export { sessionOf } from './session-id'
const base = '/dsh-presentation-coach/workspace'
const asrModel = 'qwen-audio-3.0-realtime-plus'

export type HostLogger = {
  recent?: (sessionTag?:string) => unknown[]
  level?: () => string
  debug(category: string, message: string, fields?: Record<string, unknown>): void
  info(category: string, message: string, fields?: Record<string, unknown>): void
  warn(category: string, message: string, fields?: Record<string, unknown>): void
  error(category: string, message: string, fields?: Record<string, unknown>): void
  child(fields: Record<string, unknown>): HostLogger
}
const silentLogger: HostLogger = {
  debug() {}, info() {}, warn() {}, error() {},
  child() { return silentLogger },
}

function sessionTag(value: unknown) {
  return typeof value === 'string' && value ? createHash('sha256').update(value).digest('hex').slice(0, 12) : undefined
}

type Caption = { text: string; final: boolean; begin: number; end: number }
type Stage = 'connecting' | 'ready' | 'finishing' | 'finished' | 'failed'

class Recognition {
  readonly id = randomUUID()
  readonly events: Caption[] = []
  stage: Stage = 'connecting'
  error = ''
  lastUse = Date.now()
  private readonly started = Date.now()
  private readonly log?: HostLogger
  private socket: WebSocket
  private utterances = new Map<string, { begin: number; end: number }>()
  private finishTimer?: ReturnType<typeof setTimeout>
  private timeout?: ReturnType<typeof setTimeout>
  constructor(key: string, logger?: HostLogger) {
    this.log = logger?.child({ session: sessionTag(this.id) })
    const domain = key.startsWith('sk-sp-') ? 'token-plan.maas.qianwenaiapi.com' : 'maas.qianwenaiapi.com'
    this.socket = new WebSocket('wss://' + domain + '/api-ws/v1/realtime?model=' + asrModel, {
      headers: { Authorization: 'Bearer ' + key }, handshakeTimeout: 15000,
    })
    this.socket.on('unexpected-response', (_req, res) => {
      res.resume()
      this.fail(res.statusCode === 401 || res.statusCode === 403 ? '密钥无效或未开通此语音模型，请核对千问或百炼权限' :
        '千问实时识别连接失败（HTTP ' + res.statusCode + '）')
    })
    this.socket.on('error', () => this.fail('千问实时识别连接失败'))
    this.socket.on('close', () => { if (this.stage !== 'finished') this.fail('千问实时识别连接已关闭') })
    this.socket.on('open', () => this.send({ type:'session.update', session:{
      modalities:['text'], input_audio_format:'pcm', input_audio_transcription:{model:'gummy-realtime-v1'},
      turn_detection:{type:'server_vad',threshold:0.5,silence_duration_ms:600,create_response:false},
    } }))
    this.socket.on('message', data => {
      try {
        const message = JSON.parse(data.toString())
        const event = message.type
        if (event === 'session.updated' && this.stage === 'connecting') {
          this.stage = 'ready'
          this.log?.info('speech', 'ready', { model: asrModel, durationMs: Date.now() - this.started })
        }
        const id = message.item_id
        if (event === 'input_audio_buffer.speech_started') {
          clearTimeout(this.finishTimer)
          this.utterances.set(id, {begin:message.audio_start_ms, end:0})
        }
        const timing = this.utterances.get(id)
        if (event === 'input_audio_buffer.speech_stopped' && timing) timing.end = message.audio_end_ms
        if (event === 'conversation.item.input_audio_transcription.delta' ||
          event === 'conversation.item.input_audio_transcription.completed') {
          const final = event.endsWith('.completed')
          const text = final ? message.transcript : (message.text ?? '') + (message.stash ?? message.delta ?? '')
          if (text) this.events.push({text,final,begin:timing?.begin ?? 0,end:timing?.end ?? 0})
          if (final) { this.utterances.delete(id); this.settle() }
        }
        if (event === 'error' || event === 'conversation.item.input_audio_transcription.failed') this.fail('千问未完成转写，请核对语音模型权限和额度')
      } catch { this.fail('实时识别返回了无效事件') }
    })
  }
  private send(event: object) { this.socket.send(JSON.stringify(event)) }
  private settle() {
    if (this.stage !== 'finishing' || this.utterances.size) return
    clearTimeout(this.finishTimer)
    this.finishTimer = setTimeout(() => {
      clearTimeout(this.timeout); this.stage = 'finished'; this.socket.close()
      this.log?.info('speech', 'finished', {
        durationMs: Date.now() - this.started,
        captions: this.events.length,
      })
    }, 1800)
  }
  fail(message: string) {
    if (this.stage === 'failed') return
    const previous = this.stage
    if (!this.error) this.error = message
    clearTimeout(this.timeout); clearTimeout(this.finishTimer)
    this.stage = 'failed'
    if (previous !== 'finished') {
      this.log?.warn('speech', 'failed', {
        code:'SPEECH_FAILED',
        durationMs: Date.now() - this.started,
      })
    }
    if (this.socket.readyState !== WebSocket.CLOSED) this.socket.terminate()
  }
  audio(data: Buffer) {
    if (this.stage !== 'ready') throw new Error('当前会话未就绪')
    this.send({type:'input_audio_buffer.append', audio:data.toString('base64')})
  }
  finish() {
    if (this.stage !== 'ready') return
    this.stage = 'finishing'
    this.send({type:'input_audio_buffer.append',audio:Buffer.alloc(32000).toString('base64')})
    this.timeout=setTimeout(()=>this.fail('等待最后一句转写超时'),20000)
    this.settle()
  }
}

async function body(req: IncomingMessage, limit: number) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('输入超过本次处理上限')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function analyze(ctx: Host, mode:'question'|'research', input: Study, log?: HostLogger) {
  const started = Date.now()
  if (mode === 'question') {
    const value = await askWithAgent(ctx,input,AbortSignal.timeout(15000))
    if (typeof value?.question !== 'string') throw Error('现场追问格式错误')
    const q = value.question.trim()
    log?.info('question', 'completed', {
      page: input.page,
      durationMs: Date.now() - started,
      model: value.selection.model,
      hasQuestion: q.length > 0,
      updates: Array.isArray(value.updates) ? value.updates.length : 0,
    })
    return {question:Array.from(q).length<=questionLimit ? q : '', updates:value.updates, model:value.selection.model}
  }
  const sources = validateSources(input.sources)
  const study = {...input,sources}
  const result = await investigate(ctx,study,AbortSignal.timeout(90000))
  const checked=await evaluate(result.sources,result.proposal,claims=>
    reviewWithAgent(ctx,claims[0],AbortSignal.timeout(40000)))
  log?.info('research', 'completed', {
    page: input.page,
    durationMs: Date.now() - started,
    model: result.selection.model,
    reviewer: result.selection.model,
    session: sessionTag(result.sessionId),
    sources: sources.length,
    activity: result.activity.length,
    checks: checked.checks.length,
    accepted: checked.accepted.length,
  })
  return {...checked,activity:result.activity,sessionId:result.sessionId,selection:result.selection,reviewer:result.selection.model}
}

type Credentials = {
  resolve(ref: string): Promise<{ value: string } | undefined>
  set(ref: string, value: string): Promise<void>
  unset(ref: string): Promise<void>
}
const savedKey = 'PRESENTATION_COACH_QIANWEN_API_KEY'
async function credential(service: Credentials) {
  for (const ref of [savedKey, 'QIANWEN_API_KEY', 'DASHSCOPE_API_KEY']) {
    const saved=(await service.resolve(ref))?.value?.trim()
    const value=saved||process.env[ref]?.trim()
    if(value)return {value,source:ref===savedKey&&saved?'plugin':'system',ref,environment:!saved}
  }
}

async function verifySpeech(key: string) {
  const session = new Recognition(key)
  try {
    const deadline = Date.now() + 17000
    while (session.stage === 'connecting' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    if (session.stage !== 'ready') throw new Error(session.error || '连接超时，请检查网络后重试')
  } finally {
    session.fail('连接测试结束')
  }
}

async function dshVersion(){
  const entry=process.argv[1]
  const root=entry&&isAbsolute(entry)?dirname(dirname(entry)):undefined
  for(const dir of [root,process.env.DSH_INSTALL_DIR]){
    if(!dir)continue
    try{
      const pkg=JSON.parse(await readFile(join(dir,'package.json'),'utf8'))
      if(['@deepseek-ai/dsh','@deepseek-ai/dsh-desktop-host'].includes(pkg.name)&&typeof pkg.version==='string')return pkg.version
    }catch{/* Older hosts may not expose the manifest. */}
  }
}
type Host = Native & Partial<ConversationHost> & {sessionProjections?:ProjectionService} & { credentials: Credentials; effect: (setup: () => () => void) => void; webServer: { register: (route: {
  kind: string; path: string; auth:'required'; handler: (req: IncomingMessage, res: ServerResponse, peer?:{principal:{kind:string};signal?:AbortSignal}) => Promise<void>
}) => () => void } }
declare const coachBuild:string
export function apply(ctx: Host, logger: HostLogger = silentLogger, metrics:HostLogger=silentLogger) {
  const log = logger
  const disk=projectDisk()
  const archive=archiveDisk(disk.location)
  const cloud=cloudSync(ctx.credentials,disk.location,async()=>{
    const opts=await archive(new URLSearchParams({action:'settings'}),Buffer.alloc(0))
    return opts as {enabled:boolean;audio:boolean}
  })
  const bridge=new SlideBridge(logger)
  if(ctx.on && ctx.tools)bridge.install(ctx as Host & ConversationHost)
  const sessions = new Map<string, Recognition>()
  const projections=ctx.sessionProjections
  const assets: Record<string, [string, string]> = {
    'math.js':['math.js','text/javascript'],
    'studio.js':['studio.js','text/javascript'],
    'pdf-export.js':['pdf-export.js','text/javascript'],
    'pdf.js': ['pdf.js', 'text/javascript'], 'client.css': ['client.css', 'text/css'],
    'worker.mjs': ['worker.mjs', 'text/javascript'], 'capture.js': ['capture.js', 'text/javascript'],
  }
  ctx.effect(() => {
    const timer = setInterval(() => {
      for (const [id, session] of sessions) if (Date.now() - session.lastUse > 120000) {
        log.warn('speech', 'session expired', { session: sessionTag(id) })
        session.fail('会话已过期'); sessions.delete(id)
      }
    }, 30000)
    return () => {
      clearInterval(timer)
      disk.close()
      bridge.commands.close()
      for (const s of sessions.values()) s.fail('插件已卸载')
      log.debug('speech', 'sessions disposed', { count: sessions.size })
      sessions.clear()
    }
  })
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: base, auth:'required', async handler(req, res, peer) {
    const requestId = randomUUID()
    const started = Date.now()
    const url = new URL(req.url ?? '/', 'http://localhost')
    const op = url.pathname.slice(base.length + 1)
    const incoming=req.headers['x-coach-trace-id']
    const traceId=op==='export-pdf'&&typeof incoming==='string'&&/^[a-f0-9-]{36}$/.test(incoming)?incoming:requestId
    const reqLog = log.child({ requestId, op,traceId })
    const json = (data: unknown, status = 200) => {
      const payload = status >= 400 && data && typeof data === 'object' && !('requestId' in data)
        ? {code:status===403?'FORBIDDEN':status===404?'NOT_FOUND':'REQUEST_FAILED', ...(data as Record<string, unknown>), requestId,traceId }
        : data
      res.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-coach-request-id': requestId,
      })
      res.end(JSON.stringify(payload))
    }
    res.on?.('finish', () => reqLog.debug('route', 'finished', {
      status: res.statusCode,
      durationMs: Date.now() - started,
    }))
    try {
      if (req.method === 'GET' && Object.hasOwn(assets, op)) {
          const [file, mime] = assets[op]
          const bytes = await readFile(join(__dirname, file))
          res.writeHead(200, { 'content-type': mime, 'x-coach-request-id': requestId }); res.end(bytes)
        return
      }
      // A DSH remote connection may also arrive via the loopback bridge.
      // The caller identity belongs to DSH, never to a request-supplied header.
      if(peer?.principal?.kind!=='owner'||peer.signal?.aborted){
        reqLog.warn('route', 'forbidden', { reason: 'owner required' })
        json({error:'请在工作区所有者的连接中操作演讲项目。'},403);return
      }
      const origin = req.headers.origin
      if (req.method !== 'POST' || req.headers['x-presentation-coach'] !== '1' ||
          (origin && origin !== 'dsh-app://app' && origin !== 'http://' + req.headers.host && origin !== 'https://' + req.headers.host)) {
        reqLog.warn('route', 'rejected', { reason: 'origin or method' })
        json({ error: '需要从插件工作区操作' }, 403); return
      }
      if(op==='usage'||op==='call-analysis'){
        const raw=JSON.parse((await body(req,32*1024)).toString())
        const sessionId=typeof raw?.sessionId==='string'&&/^(?:session-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(raw.sessionId)?raw.sessionId:undefined
        const agent=(sessionId?ctx.agents?.get?.(sessionId):undefined) as {id?:string;session?:{id:string;ownEvents?:()=>Parameters<typeof sessionAnalysis>[0]}}|undefined
        const session=agent?.session
        const current=session&&session.id===sessionId&&(!agent?.id||agent.id===sessionId)?session:undefined
        const own=current?.ownEvents?.()
        const events=own&&!Array.isArray(own)?Array.from(own):own
        const usage=sessionId?sessionUsage(projections,sessionId,events,Date.now(),current):{available:false,reason:'缺少 DSH 会话标识'}
        if(op==='call-analysis'){
          const traces=sessionId?log.recent?.(sessionTag(sessionId)) as Parameters<typeof sessionAnalysis>[1]:undefined
          const analysis=events?sessionAnalysis(events,traces):undefined
          json({analysis,usage,history:await performanceHistory().catch(()=>[])});return
        }
        json(usage)
        return
      }
      if(op==='cloud'){
        const input=JSON.parse((await body(req,8*1024*1024)).toString())
        const result=await cloud(input,(message,fields)=>{
          if(message==='failed')reqLog.warn('sync',message,fields)
          else reqLog.info('sync',message,fields)
        },requestId)
        json(result);return
      }
      if(op==='archive'||op==='compress-recording'){
        const bytes=await body(req,256*1024*1024)
        const result=op==='archive'?await archive(url.searchParams,bytes):await compress(bytes)
        if(Buffer.isBuffer(result)){
          res.writeHead(200,{'content-type':'application/octet-stream','cache-control':'no-store','x-coach-request-id':requestId})
          res.end(result)
        }else json(result)
        return
      }
      if(op==='project-disk'){
        const input=JSON.parse((await body(req,128*1024*1024)).toString())
        json(await disk.run(input));return
      }
      if(op==='capabilities'){json(capabilities(process.platform));return}
      if(op==='diagnostics'){
        json({level:log.level?.(),events:log.recent?.()??[],metrics:metrics.recent?.()??[],node:process.version,platform:process.platform,arch:process.arch,dsh:await dshVersion()});return
      }
      if(op==='performance'){
        const events=JSON.parse((await body(req,32768)).toString())
        if(!Array.isArray(events)||events.length>50)throw Error('性能记录格式错误')
        for(const event of events){
          if(!event||!['import','preview','save','sync.read','sync.write','batch','media','batch.layout','batch.snapshot','batch.sync','batch.update','batch.formula','batch.persist','layout','layout.repair','formula','export.pptx','export.pdf','export.both','export.multi'].includes(event.operation))continue
          const fields:Record<string,unknown>={schemaVersion:1,requestId,build:typeof coachBuild==='string'?coachBuild:'dev',
            projectHash:sessionTag(event.project),success:event.success===true,operation:event.operation}
          for(const field of ['pages','images','durationMs','layoutMs','pptxMs','pdfMs','bytes','changed','removed','remapped','reflowed','revision','projects','formulas','hits','misses','failed']){
            const value=event[field]
            if(Number.isFinite(value)&&value>=0&&value<=1e10)fields[field]=Math.round(value*100)/100
          }
          if(fields.durationMs===undefined)continue
          for(const field of ['cacheHit','worker','imageOnly','incremental'])if(typeof event[field]==='boolean')fields[field]=event[field]
          for(const field of ['operationId','conversionId','traceId'])if(typeof event[field]==='string'&&/^[a-f0-9-]{36}$/.test(event[field]))fields[field]=event[field]
          if(['permission','invalid','conflict','io'].includes(event.reason))fields.reason=event.reason
          metrics.info('performance',event.operation,fields)
        }
        json({ok:true});return
      }
      if(op==='studio-wait'||op==='studio-command'||op==='studio-result'){
        const {sessionId,token,id,error,status,issue}=JSON.parse((await body(req,op==='studio-result'?2500000:16384)).toString())
        if(typeof sessionId!=='string'||!sessionId||sessionId.length>256)throw Error('会话无效')
        if(op==='studio-wait'){
          if(token!==undefined&&(typeof token!=='string'||!/^[a-f0-9-]{36}$/.test(token)))throw Error('关联无效')
          if(res.destroyed)return
          const controller=new AbortController(),cancel=()=>controller.abort()
          res.once?.('close',cancel)
          try{
            const ready=await bridge.commands.wait(sessionId,token,controller.signal)
            if(!res.destroyed)json({ready})
          }finally{res.off?.('close',cancel)}
          return
        }
        if(op==='studio-command')json({command:bridge.commands.take(sessionId)})
        else {
          const operation=bridge.commands.trace(sessionId,id)
          // The request body already has a byte limit. A second character cut
          // would turn valid element lists and audit reports into broken JSON.
          const ok=bridge.commands.reply(sessionId,id,typeof error==='string'?error.slice(0,800):undefined,
            typeof status==='string'?status:undefined,issue)
          reqLog.debug('studio','panel receipt',{traceId:operation??traceId,session:sessionTag(sessionId),accepted:ok,success:ok&&!error})
          json({ok})
        }
        return
      }
      if(op==='studio-focus'){
        if(!ctx.on||!ctx.tools?.guard)throw Error('当前宿主不支持原生改稿')
        const input = JSON.parse((await body(req,10*1024*1024)).toString())
        const result = bridge.focus(input)
        if(input.target||input.clear)reqLog.debug('studio', 'focus', {
          linked: result.linked,
          clear: !!input.clear,
          reason: 'reason' in result ? result.reason : undefined,
          page: Number.isInteger(input.target?.index) ? input.target.index + 1 : undefined,
          session: sessionTag(input.sessionId),
        })
        json(result)
        return
      }
      if(op==='verify-powerpoint'||op==='verify-keynote'){
        const keynote=op==='verify-keynote'
        if(peer?.principal?.kind!=='owner'||req.headers['x-coach-static-check']!==(keynote?'keynote':'powerpoint')||
          !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress??'')){
          json({error:`请由本机所有者从导出窗口选择 ${keynote?'Keynote':'PowerPoint'} 静态检查`},403);return
        }
        const bytes=await body(req,256*1024*1024)
        if(res.destroyed)return
        const {pdf,platform,media}=await (keynote?checkKeynote:checkPowerPoint)(bytes)
        if(res.destroyed)return
        res.writeHead(200,{'content-type':'application/pdf','cache-control':'no-store','x-coach-request-id':requestId,
          'x-coach-platform':platform,'x-coach-media':encodeURIComponent(JSON.stringify(media))})
        res.end(pdf);return
      }
      if (op === 'export-pdf') {
        const bytes=await body(req,256*1024*1024)
        if(bytes.length<4||bytes.readUInt32LE(0)!==0x04034b50)throw Error('无效的 PPTX 文件')
        const {pdf}=await convertSlides(bytes,'pptx',true)
        reqLog.info('render','pdf exported',{bytes:pdf.length,durationMs:Date.now()-started})
        res.writeHead(200,{'content-type':'application/pdf','cache-control':'no-store','x-coach-request-id':requestId})
        res.end(pdf)
        return
      }
      if (op === 'import') {
        const bytes = await body(req, 256 * 1024 * 1024)
        const result = await convertSlides(bytes, url.searchParams.get('format'))
        reqLog.info('import', 'completed', {
          format: url.searchParams.get('format'),
          bytes: bytes.byteLength,
          notes: result.notes.length,
        })
        json({pdf:result.pdf.toString('base64'),notes:result.notes})
        return
      }
      if(op==='saved-credential'){
        // The desktop bridge strips Origin. Never trust loopback alone for remote peers.
        if(peer?.principal?.kind!=='owner'||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress??'')||
          (origin&&origin!=='dsh-app://app')){
          json({error:'请在本机 DSH 桌面打开设置'},403);return
        }
        const kind=JSON.parse((await body(req,128)).toString())
        if(kind!=='speech'&&kind!=='cloud'){json({error:'不支持的凭据类型'},400);return}
        try{
          let value:string|undefined
          if(kind==='speech')value=(await credential(ctx.credentials))?.value
          else{
            const config=await cloudConfig(ctx.credentials)
            if(config&&config.root===await disk.location())value=config.password
          }
          if(typeof value!=='string'||!value){json({error:'未找到已保存的凭据，请重新打开设置'},404);return}
          json({value})
        }catch{json({error:'无法读取已保存的凭据'},400)}
        return
      }
      if (op === 'speech-status'||op === 'speech-forget') {
        if(op==='speech-forget'){
          await ctx.credentials.unset(savedKey)
          reqLog.info('speech', 'credential forgotten')
        }
        const current=await credential(ctx.credentials)
        json({source:current?.source??'none',ref:current?.ref,environment:current?.environment});return
      }
      if (op === 'speech-verify') {
        const { key } = JSON.parse((await body(req, 4096)).toString() || '{}')
        if (key !== undefined && (typeof key !== 'string' || !/^[\x21-\x7e]{8,2048}$/.test(key))) {
          throw new Error('请粘贴完整的千问 API Key')
        }
        const current = key ? { value: key, source: 'plugin' } : await credential(ctx.credentials)
        if (!current) throw new Error('请先填写千问 API Key')
        await verifySpeech(current.value)
        if (key) await ctx.credentials.set(savedKey, key)
        reqLog.info('speech', 'verified', { source: current.source, saved: !!key })
        json({ source: current.source }); return
      }
      if (op === 'start') {
        if ([...sessions.values()].filter(s => ['ready','connecting','finishing'].includes(s.stage)).length >= 4) throw new Error('实时录音会话已满')
        const key = await credential(ctx.credentials)
        if (!key) throw new CoachError('SPEECH_CREDENTIAL_MISSING','请在语音识别设置中填写千问 API Key',{next:'stop'})
        const s = new Recognition(key.value, reqLog)
        sessions.set(s.id, s)
        reqLog.info('speech', 'started', { session: sessionTag(s.id), model: asrModel, credentialSource: key.source })
        json({ id: s.id }); return
      }
      if (op === 'question' || op === 'research') {
        json(await analyze(ctx, op, JSON.parse((await body(req, 16 * 1024 * 1024)).toString()), reqLog)); return
      }
      const s = sessions.get(url.searchParams.get('id') ?? '')
      if (!s) {
        reqLog.warn('speech', 'unknown session', { code:'SPEECH_EXPIRED',session: sessionTag(url.searchParams.get('id') ?? '') })
        json({ error: '会话已过期',code:'SPEECH_EXPIRED' }, 404); return
      }
      s.lastUse = Date.now()
      if (op === 'audio') s.audio(await body(req, 128000))
      else if (op === 'finish') s.finish()
      else if (op !== 'events') {
        reqLog.warn('route', 'unknown operation', { op })
        json({ error: '未知操作' }, 404); return
      }
      const cursor = Number(url.searchParams.get('after') ?? 0)
      if(s.error)reqLog.warn('speech','failed',{code:'SPEECH_FAILED',session:sessionTag(s.id)})
      json({ stage: s.stage, error: s.error,...(s.error&&{code:'SPEECH_FAILED',requestId,traceId}), ...(op === 'events' && { events: s.events.slice(cursor), cursor: s.events.length }) })
    } catch (error) {
      const code=error instanceof CoachError?error.code:error instanceof SyntaxError?'INVALID_JSON':
        op==='question'?'QUESTION_FAILED':op==='research'?'RESEARCH_FAILED':op==='export-pdf'?'PDF_FAILED':
        op==='import'?'IMPORT_FAILED':op.startsWith('speech-')||['start','audio','finish','events'].includes(op)?'SPEECH_FAILED':'REQUEST_FAILED'
      reqLog.error('route','request failed',{code,durationMs:Date.now()-started,errorType:error instanceof Error?error.name:'unknown'})
      json({code,error:error instanceof SyntaxError?'请求格式不正确':error instanceof Error?error.message:'插件请求失败'},400)
    }
  } }))
  return { bridge }
}
