import { describe, expect, it, vi } from 'vitest'
import { clipQueue, phrases, type Clip } from '../web/audio/phrases.js'
import { wav } from '../web/audio/wav.js'

const voice = new Float32Array(800).fill(0.1)
const quiet = new Float32Array(800)

describe('Microphone transcription', () => {
  it('sends independent WAV recordings at the microphone sample rate', async () => {
    const file = wav([new Float32Array([-2, 0, 0.5]), new Float32Array([2])], 48000)
    const view = new DataView(await file.arrayBuffer())
    expect(file.type).toBe('audio/wav')
    expect(new TextDecoder().decode(view.buffer.slice(0, 4))).toBe('RIFF')
    expect(view.getUint32(24, true)).toBe(48000)
    expect(view.getUint32(40, true)).toBe(8)
    expect(view.getInt16(44, true)).toBe(-32767)
    expect(view.getInt16(50, true)).toBe(32767)
  })

  it('avoids uploading silence, previews speech and commits once after a pause', () => {
    const clips: Clip[] = []
    const input = phrases(16000, (clip) => clips.push(clip))
    for (let i = 0; i < 80; i++) input.push(quiet)
    expect(clips).toHaveLength(0)
    for (let i = 0; i < 55; i++) input.push(voice)
    expect(clips.map((c) => c.final)).toEqual([false, false, false])
    expect(clips[0]!.audio.size).toBe(44 + 16000 * 2)
    expect(clips[1]!.audio.size).toBeGreaterThan(clips[0]!.audio.size)
    for (let i = 0; i < 20; i++) input.push(quiet)
    input.finish()
    expect(clips.filter((c) => c.final)).toHaveLength(1)
  })

  it('flushes the last words on stop and bounds memory without losing continuous speech', () => {
    const clips: Clip[] = []
    const input = phrases(16000, (clip) => {
      if (clip.final) clips.push(clip)
    })
    for (let i = 0; i < 601; i++) input.push(voice)
    input.finish()
    expect(clips.length).toBeGreaterThan(2)
    expect(clips.reduce((size, clip) => size + clip.audio.size - 44, 0)).toBe(601 * voice.length * 2)
    expect(clips.at(-1)!.audio.size).toBeLessThan(12 * 16000 * 2 + 44)
  })

  it('skips stale drafts while a slow request runs and keeps final phrases in order', async () => {
    const received: string[] = []
    const { promise, resolve } = Promise.withResolvers<void>()
    const queue = clipQueue(async (clip) => {
      await promise
      received.push(await clip.audio.text())
    }, vi.fn())
    const submit = (text: string, final = false) => queue.add({ audio: new Blob([text]), final })
    submit('first draft')
    submit('obsolete')
    submit('first phrase', true)
    submit('second draft')
    submit('second phrase', true)
    resolve()
    await queue.finished()
    expect(received).toEqual(['first draft', 'first phrase', 'second phrase'])
  })

  it('stops the queue on failure rather than appending later words past a gap', async () => {
    const failure = new Error('offline')
    const report = vi.fn<(reason: unknown) => void>()
    const send = vi.fn<(clip: Clip) => Promise<void>>(async () => {
      throw failure
    })
    const queue = clipQueue(send, report)
    queue.add({ audio: new Blob(['one']), final: true })
    queue.add({ audio: new Blob(['two']), final: true })
    await queue.finished()
    expect(send).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(failure)
  })
})
