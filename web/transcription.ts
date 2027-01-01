export type Language = 'auto' | 'en' | 'ar' | 'de'
export type Result = { text: string; seconds: number }
export type Recognition = { model: 'tinyasr' | 'whisper-small'; speakers: boolean }
export const maxFileBytes = 8 * 1024 * 1024 - 1024

type Event =
  | { type: 'transcript.text.delta'; delta: string }
  | { type: 'transcript.text.done'; text: string; usage?: { seconds: number } }

export const readTranscript = async (
  body: ReadableStream<Uint8Array>,
  draft: (text: string) => void,
): Promise<Result> => {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const frames = buffer.split(/\r?\n\r?\n/)
      buffer = done ? '' : frames.pop()!
      for (const frame of frames) {
        const data = frame
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n')
        if (!data) continue
        const event = JSON.parse(data) as Event
        if (event.type === 'transcript.text.done' && typeof event.text === 'string') {
          return { text: event.text.trim(), seconds: event.usage?.seconds ?? 0 }
        }
        if (event.type === 'transcript.text.delta' && typeof event.delta === 'string') {
          text += event.delta
          draft(text)
        }
      }
      if (done) throw new Error('The stream ended early. The transcript may be incomplete.')
    }
  } finally {
    void reader.cancel().catch(() => undefined)
  }
}

export const transcribe = async (
  audio: Blob,
  language: Language,
  signal: AbortSignal,
  draft: (text: string) => void,
  options: Recognition = { model: 'tinyasr', speakers: false },
) => {
  if (audio.size === 0) throw new Error('The selected file is empty.')
  if (audio.size > maxFileBytes) throw new Error('Select a recording smaller than 8 MB.')
  const form = new FormData()
  form.set('model', options.model)
  if (options.speakers) form.set('diarize', 'true')
  form.set('stream', 'true')
  if (language !== 'auto') form.set('language', language)
  form.set('file', audio, audio instanceof File ? audio.name : 'microphone.wav')
  const response = await fetch('/v1/audio/transcriptions', {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
    redirect: 'manual',
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(options.speakers || options.model === 'whisper-small' ? 600000 : 240000),
    ]),
  })
  if ([0, 401, 403].includes(response.status))
    throw new Error('Your session expired. Copy any text you need and reload to sign in.')
  if (response.status === 413) throw new Error('Select a recording smaller than 8 MB.')
  if (response.status === 503) throw new Error('TinyASR is busy. Try again in 30 seconds.')
  if (!response.ok) throw new Error('TinyASR could not read the recording. Try another file or language.')
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream'))
    throw new Error('Expected a transcript stream. Reload the page and sign in again.')
  return readTranscript(response.body, draft)
}
