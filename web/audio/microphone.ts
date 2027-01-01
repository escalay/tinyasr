import captureUrl from './capture.worklet.ts?worker&url'
import { transcribe, type Language } from '../transcription.js'
import { clipQueue, phrases } from './phrases.js'
import { wav } from './wav.js'

type Input = {
  language: Language
  signal: AbortSignal
  reading: (level: number, seconds: number) => void
  draft: (text: string) => void
  commit: (text: string) => void
  failed: (reason: unknown) => void
}

export const startMicrophone = async ({ signal, language, reading, draft, commit, failed }: Input) => {
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode)
    throw new Error(
      'Microphone capture needs a browser with Web Audio and a secure connection. You can upload a file instead.',
    )

  const context = new AudioContext({ sampleRate: 16000 })
  const recording: Float32Array[] = []
  let stream: MediaStream | undefined
  let node: AudioWorkletNode | undefined
  let seconds = 0
  let stopping = false
  let drained: (() => void) | undefined
  let visible = 0
  const queue = clipQueue(async (clip) => {
    // Each longer preview starts its stream from the beginning of the phrase.
    const result = await transcribe(clip.audio, language, signal, (value) => {
      if (value.length >= visible) {
        visible = value.length
        draft(value)
      }
    })
    if (signal.aborted) return
    if (clip.final) {
      visible = 0
      commit(result.text)
    } else if (result.text.length >= visible) {
      visible = result.text.length
      draft(result.text)
    }
  }, failed)
  const buffer = phrases(context.sampleRate, queue.add)
  const release = () => {
    stopping = true
    stream?.getTracks().forEach((track) => track.stop())
    node?.disconnect()
    node?.port.close()
    if (context.state !== 'closed') void context.close()
    drained?.()
  }
  signal.addEventListener(
    'abort',
    () => {
      queue.cancel()
      release()
    },
    { once: true },
  )

  try {
    await context.resume()
    signal.throwIfAborted()
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true },
    })
    signal.throwIfAborted()
    await context.audioWorklet.addModule(captureUrl)
    signal.throwIfAborted()
    node = new AudioWorkletNode(context, 'capture', { channelCount: 1, channelCountMode: 'explicit' })
    node.onprocessorerror = () => failed(new Error('Audio capture stopped unexpectedly. Start the microphone again.'))
    stream.getAudioTracks()[0]!.onended = () => {
      if (!stopping) failed(new Error('The microphone disconnected. Select an available microphone and try again.'))
    }
    node.port.onmessage = ({ data }: MessageEvent<Float32Array | null>) => {
      if (signal.aborted) return
      if (data === null) return drained?.()
      if (seconds < 240) recording.push(data)
      else if (recording.length) recording.length = 0
      seconds += data.length / context.sampleRate
      reading(buffer.push(data), seconds)
    }
    context.createMediaStreamSource(stream).connect(node).connect(context.destination)
  } catch (error) {
    release()
    throw error
  }

  return async () => {
    stopping = true
    await new Promise<void>((resolve) => {
      const fallback = window.setTimeout(resolve, 500)
      drained = () => {
        clearTimeout(fallback)
        resolve()
      }
      node!.port.postMessage('finish')
      stream?.getTracks().forEach((track) => track.stop())
    })
    release()
    if (!signal.aborted) buffer.finish()
    await queue.finished()
    if (recording.length && !signal.aborted) return wav(recording, context.sampleRate)
  }
}
