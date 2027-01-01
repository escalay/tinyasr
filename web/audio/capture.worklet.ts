declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: typeof Capture): void

class Capture extends AudioWorkletProcessor {
  private readonly frame = new Float32Array(Math.round(sampleRate / 20))
  private used = 0
  private active = true

  constructor() {
    super()
    this.port.onmessage = () => {
      this.active = false
      if (this.used) this.port.postMessage(this.frame.slice(0, this.used))
      this.port.postMessage(null)
    }
  }

  process(inputs: Float32Array[][]) {
    const samples = inputs[0]?.[0]
    if (!this.active || !samples) return this.active
    for (const sample of samples) {
      this.frame[this.used++] = sample
      if (this.used === this.frame.length) {
        this.port.postMessage(this.frame)
        this.used = 0
      }
    }
    return true
  }
}

registerProcessor('capture', Capture)
