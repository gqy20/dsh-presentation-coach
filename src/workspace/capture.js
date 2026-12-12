class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buffer = new Int16Array(3200)
    this.used = 0
    this.port.onmessage = () => {
      if (this.used) this.port.postMessage(this.buffer.slice(0, this.used))
      this.port.postMessage('flushed')
    }
  }
  process(inputs) {
    const mono = inputs[0]?.[0]
    if (mono) for (const sample of mono) {
      this.buffer[this.used++] = Math.round(Math.max(-1, Math.min(1, sample)) * 32767)
      if (this.used === this.buffer.length) {
        this.port.postMessage(this.buffer.slice())
        this.used = 0
      }
    }
    return true
  }
}
registerProcessor('presentation-coach-capture', Capture)
