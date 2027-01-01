import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { maxFileBytes, readTranscript, transcribe } from '../web/transcription.js'

const encoder = new TextEncoder()
const event = (value: object) => 'data: ' + JSON.stringify(value) + '\r\n\r\n'
const done = event({ type: 'transcript.text.done', text: 'مرحبا بك.', usage: { seconds: 3 } })

describe('Streaming file transcription', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('displays partial Arabic text before the last event even across byte boundaries', async () => {
    const drafts: string[] = []
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const writer = writable.getWriter()
    const result = readTranscript(readable, (text) => drafts.push(text))
    const segment = event({ type: 'transcript.text.delta', delta: 'مرحبا' })
    for (const byte of encoder.encode(': keep-alive\r\n\r\n' + segment)) await writer.write(Uint8Array.of(byte))
    expect(drafts).toEqual(['مرحبا'])
    await writer.write(encoder.encode(event({ type: 'transcript.text.delta', delta: ' بك' }) + done))
    expect(await result).toEqual({ text: 'مرحبا بك.', seconds: 3 })
    expect(drafts).toEqual(['مرحبا', 'مرحبا بك'])
  })

  it('keeps the recognized words and reports an interrupted stream', async () => {
    const seen = vi.fn<(text: string) => void>()
    const stream = new Response(event({ type: 'transcript.text.delta', delta: 'Hallo' })).body!
    await expect(readTranscript(stream, seen)).rejects.toThrow('incomplete')
    expect(seen).toHaveBeenCalledWith('Hallo')
  })

  it('uses the owner session for both automatic detection and a chosen language', async () => {
    const send = vi.fn<typeof fetch>(
      async () => new Response(done, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } }),
    )
    vi.stubGlobal('fetch', send)
    for (const language of ['auto', 'ar', 'en', 'de'] as const) {
      const file = new File(['recording'], 'voice.wav')
      await transcribe(file, language, new AbortController().signal, vi.fn())
      const [path, options] = send.mock.calls.at(-1)!
      const body = options!.body as FormData
      expect(path).toBe('/v1/audio/transcriptions')
      expect(options!.credentials).toBe('same-origin')
      expect(options!.headers).toBeUndefined()
      expect(body.get('file')).toBeInstanceOf(File)
      expect(body.get('stream')).toBe('true')
      expect(body.get('language')).toBe(language === 'auto' ? null : language)
    }
  })

  it('refuses oversized or empty uploads before transmission and recognizes an expired sign-in', async () => {
    const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 401 }))
    vi.stubGlobal('fetch', send)
    const upload = (audio: Blob) => transcribe(audio, 'auto', new AbortController().signal, vi.fn())
    await expect(upload(new Blob([new Uint8Array(maxFileBytes + 1)]))).rejects.toThrow('8 MB')
    await expect(upload(new Blob())).rejects.toThrow('empty')
    expect(send).not.toHaveBeenCalled()
    await expect(upload(new Blob(['voice']))).rejects.toThrow('sign in')
  })

  it('serves the app and its private assets only after sign-in, preserving the existing docs', async () => {
    const app = createApp({
      origin: 'https://docs.example.com',
      access: {
        team: 'example',
        audience: 'test',
        verify: async (token) => (token === 'owner' ? 'reader@example.com' : null),
      },
      scalar: new Uint8Array(),
      speech: { baseUrl: 'http://engine:9000', key: 'secret-fixture-only', send: vi.fn<typeof fetch>() },
    })
    const headers = { 'cf-access-jwt-assertion': 'owner' }
    expect((await app.request('/app/')).status).toBe(401)
    expect((await app.request('/app', { headers })).headers.get('location')).toBe('/app/')
    const appPage = await app.request('/app/', { headers })
    expect(appPage.status).toBe(200)
    expect(appPage.headers.get('permissions-policy')).toContain('microphone=(self)')
    const html = await appPage.text()
    expect(html).toContain('Live transcription')
    expect(html).not.toContain('secret-fixture-only')
    const assets = [...html.matchAll(/(?:src|href)="(\/app\/assets\/[^"]+)"/g)]
    expect(assets.length).toBeGreaterThanOrEqual(2)
    for (const match of assets) {
      expect((await app.request(match[1]!)).status).toBe(401)
      const resource = await app.request(match[1]!, { headers })
      expect(resource.status).toBe(200)
      expect(resource.headers.get('content-type')).toMatch(/javascript|css/)
      const code = await resource.text()
      expect(code).not.toContain('secret-fixture-only')
      expect(code).not.toContain('TINYASR_API_KEY')
    }
    expect((await app.request('/docs', { headers })).status).toBe(200)
  })
})
