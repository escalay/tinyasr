import { wav } from './wav.js'

export type Clip = { audio: Blob; final: boolean }

/** Process 50 ms frames, keeping a short lead-in while waiting for speech. */
export const phrases = (rate: number, send: (clip: Clip) => void) => {
  let frames: Float32Array[] = []
  let levels: number[] = []
  let talking = false
  let silence = 0

  const finish = (end = frames.length) => {
    if (talking && frames.length) send({ audio: wav(frames.slice(0, end), rate), final: true })
    frames = frames.slice(end)
    levels = levels.slice(end)
    talking = levels.some((level) => level >= 0.003)
    silence = 0
  }

  const push = (frame: Float32Array) => {
    let power = 0
    for (const sample of frame) power += sample * sample
    const level = Math.sqrt(power / frame.length)
    frames.push(frame)
    levels.push(level)
    if (level >= 0.003) {
      talking = true
      silence = 0
    } else {
      silence++
    }

    if (!talking) {
      if (frames.length > 5) {
        frames.shift()
        levels.shift()
      }
    } else if (silence >= 11) {
      finish()
    } else if (frames.length >= 240) {
      // Continuous speech still gets a boundary at the quietest recent frame.
      const tail = levels.slice(-40)
      finish(levels.length - tail.length + tail.indexOf(Math.min(...tail)) + 1)
    } else if (frames.length % 26 === 0 && silence < 4) {
      send({ audio: wav(frames, rate), final: false })
    }
    return level
  }

  return { push, finish: () => finish() }
}

/** Keep final phrases in order and replace queued previews with the newest audio. */
export const clipQueue = (recognize: (clip: Clip) => Promise<void>, onError: (reason: unknown) => void) => {
  const pending: Clip[] = []
  let running: Promise<void> | undefined
  let closed = false
  const drain = async () => {
    try {
      while (pending.length && !closed) await recognize(pending.shift()!)
    } catch (reason) {
      closed = true
      pending.length = 0
      onError(reason)
    } finally {
      running = undefined
    }
  }
  return {
    add(clip: Clip) {
      if (closed) return
      if (pending.at(-1)?.final === false) pending.pop()
      if (pending.length >= 8) {
        closed = true
        pending.length = 0
        onError(new Error('Transcription fell behind. Recording stopped. Check your connection before resuming.'))
        return
      }
      pending.push(clip)
      running ??= drain()
    },
    cancel() {
      closed = true
      pending.length = 0
    },
    async finished() {
      await running
    },
  }
}
