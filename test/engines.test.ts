import { describe, it, expect, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { configOf } from '../src/config.js'
import { transcribe } from '../web/transcription.js'

const origin = 'http://localhost:8080'
const makeApp = (workerUrl?: string) => {
  const config = configOf({ SPEECH_WORKER_URL: workerUrl, TINYASR_URL: 'http://engine:9000' })
  const send = vi.fn<typeof fetch>(async (url) =>
    String(url).endsWith('/models')
      ? Response.json({
          object: 'list',
          data: ['tinyasr', 'whisper-1'].map((id) => ({ id, object: 'model', created: 0, owned_by: 'engine' })),
        })
      : Response.json({ text: 'hello' }),
  )
  const app = createApp({ ...config, scalar: new Uint8Array(), speech: { ...config.speech, send } })
  const post = async (fields: Record<string, string>) => {
    const form = new FormData()
    form.set('file', new File(['test'], 'test.wav'))
    for (const [name, value] of Object.entries(fields)) form.set(name, value)
    return app.request(origin + '/v1/audio/transcriptions', { method: 'POST', body: form, headers: { origin } })
  }
  return { post, send, app }
}

describe('Engine routing', () => {
  it('advertises Whisper and keeps whisper-1 on the original engine', async () => {
    const { post, send, app } = makeApp('http://worker:9010')
    const listing = await (await app.request(origin + '/v1/models')).json()
    expect(listing.data.map((m: { id: string }) => m.id)).toEqual(['tinyasr', 'whisper-1', 'whisper-small'])
    expect((await post({ model: 'whisper-1' })).status).toBe(200)
    expect(send.mock.calls.at(-1)?.[0]).toBe('http://engine:9000/v1/audio/transcriptions')
    for (const model of ['tinyasr', 'whisper-small']) {
      const result = await post({ model, diarize: 'true', num_speakers: '2' })
      expect(result.status).toBe(200)
      expect(send.mock.calls.at(-1)?.[0]).toBe('http://worker:9010/v1/audio/transcriptions')
    }
  })
  it('fails explicitly without a worker and rejects invalid speaker counts', async () => {
    const { post, send } = makeApp()
    expect((await post({ model: 'whisper-small' })).status).toBe(503)
    expect((await post({ model: 'tinyasr', num_speakers: '2' })).status).toBe(400)
    expect((await post({ model: 'tinyasr', diarize: 'true', num_speakers: '0' })).status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })
  it('sends the selected final engine and returns speaker-labelled text', async () => {
    const send = vi.fn<typeof fetch>(
      async () =>
        new Response('data: {"type":"transcript.text.done","text":"Speaker 1: hello"}\n\n', {
          headers: { 'content-type': 'text/event-stream' },
        }),
    )
    vi.stubGlobal('fetch', send)
    try {
      const result = await transcribe(new Blob(['test']), 'en', new AbortController().signal, () => {}, {
        model: 'whisper-small',
        speakers: true,
      })
      const form = send.mock.calls[0]![1]!.body as FormData
      expect(form.get('model')).toBe('whisper-small')
      expect(form.get('diarize')).toBe('true')
      expect(result.text).toBe('Speaker 1: hello')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
