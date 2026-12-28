import {CoachError} from '../issues'
export const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
export async function api(path: string, data?: unknown, signal?:AbortSignal) {
  const response = await fetch('/dsh-presentation-coach/workspace/' + path, { method: 'POST', signal, headers: { 'x-presentation-coach': '1' },
    body: data instanceof ArrayBuffer ? data : data === undefined ? undefined : JSON.stringify(data) })
  const requestId=response.headers.get('x-coach-request-id')??undefined
  const result = await response.json().catch(()=>{throw new CoachError('INVALID_RESPONSE','宿主返回格式异常',{requestId,next:'check_status'})})
  if (!response.ok || result.error) throw new CoachError(result.code??'REQUEST_FAILED',result.error || '请求失败',{requestId:result.requestId??requestId,next:'check_status'})
  return result
}

// Keep the replay clock identical to the 16 kHz mono PCM sent for recognition.
export function wave(chunks: Blob[], bytes: number, sampleRate: number) {
  const header = new ArrayBuffer(44)
  const view = new DataView(header)
  function tag(offset: number, value: string) {
    new Uint8Array(header, offset, 4).set(new TextEncoder().encode(value))
  }
  tag(0, 'RIFF')
  view.setUint32(4, bytes + 36, true)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, bytes, true)
  return new Blob([header, ...chunks], {type: 'audio/wav'})
}

type Callbacks = {
  caption: (event: { text: string; final: boolean; begin: number; end: number }) => void
  pcm: (data: Blob) => void
  ready: () => void | Promise<void>; stopped: () => Promise<void>; error: (err: Error) => void
}
/** Both files and microphones use the same audio clock, PCM encoder and upstream ASR. */
export async function listen(sample: File | undefined, cb: Callbacks) {
  const context = new AudioContext({ sampleRate: 16000 })
  let stream: MediaStream | undefined, source: AudioNode | undefined
  let session = '', stopping = false, uploaded = Promise.resolve(), failure: Error | undefined
  const done = () => { stream?.getTracks().forEach(t => t.stop()); void context.close().catch(() => {}) }
  try {
    await context.resume()
    if (sample) {
      const player = context.createBufferSource()
      player.buffer = await context.decodeAudioData(await sample.arrayBuffer())
      source = player
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false })
      source = context.createMediaStreamSource(stream)

    }
    await context.audioWorklet.addModule('/dsh-presentation-coach/workspace/capture.js')
    const tap = new AudioWorkletNode(context, 'presentation-coach-capture')
    const muted = context.createGain(); muted.gain.value = 0; tap.connect(muted).connect(context.destination)
    let offline=false
    let finishLocal!:()=>void
    const localStop=new Promise<void>(resolve=>{finishLocal=resolve})
    const route = (op: string) => op + '?id=' + session
    try{
      session = (await api('start')).id
      const deadline = Date.now() + 20000
      while ((await api(route('events'))).stage !== 'ready') {
        if (Date.now() > deadline) throw new Error('实时识别启动超时')
        await pause(150)
      }
    }catch(e){
      if(!stream)throw e
      offline=true
      cb.error(new Error('语音识别不可用，继续本机录音'))
    }
    let resolveFlush: () => void
    const flushed = new Promise<void>(r => { resolveFlush = r })
    tap.port.onmessage = e => {
      if (e.data === 'flushed') { resolveFlush(); return }
      if (stream) {
        cb.pcm(new Blob([e.data]))
      }
      if(offline||failure)return
      uploaded = uploaded.then(async () => { if (!failure) await api(route('audio'), e.data.buffer) })
        .catch(err => { failure = err })
    }
    async function stop() {
      if (stopping) return
      stopping = true
      source?.disconnect()
      tap.port.postMessage('flush')
      await flushed
      finishLocal()
      if(offline)return
      await uploaded
      try { await api(route('finish')) } catch (err) { failure = err as Error }
    }
    await cb.ready()
    source.connect(tap)
    if (source instanceof AudioBufferSourceNode) {
      source.connect(context.destination)
      source.onended = () => void stop()
      source.start()
    }
    void (async () => {
      let cursor = 0, finishSince = 0
      try {
        if(offline){await localStop;return}
        while (true) {
          if (failure) throw failure
          const state = await api(route('events') + '&after=' + cursor)
          for (const caption of state.events) cb.caption(caption)
          cursor = state.cursor
          if (state.stage === 'finished') {
            if(stream&&!stopping)throw Error('实时识别提前结束')
            break
          }
          if (stopping) { finishSince ||= Date.now(); if (Date.now() - finishSince > 30000) throw new Error('等待定稿超时') }
          await pause(220)
        }
      } catch (err) {
        offline=true
        if(stream&&!stopping)cb.error(new Error('语音识别中断，继续本机录音'))
        else cb.error(err as Error)
        if(stream)await localStop
      }
      finally {
        if(offline&&session)void api(route('finish')).catch(()=>{})
        done()
        await cb.stopped()
      }
    })()
    return stop
  } catch (e) { if (session) void api('finish?id=' + session).catch(() => {}); done(); throw e }
}
