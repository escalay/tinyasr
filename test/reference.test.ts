import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { examplesCheck, examplesRun, lintOpenApi } from '../src/kit/testing/index.js'

const origin = 'https://docs.example.com'
const headers = { origin, 'cf-access-jwt-assertion': 'valid-test-assertion' }
const speech = '/v1/audio/transcriptions'
const model = { id: 'tinyasr', object: 'model', created: 0, owned_by: 'tinyasr-service' }
const json = { text: 'Good morning.', usage: { type: 'duration', seconds: 2 } }

const fixture = (
  send: typeof fetch = async (input) => {
    if (String(input).endsWith('/models')) return Response.json({ object: 'list', data: [model] })
    if (String(input).endsWith('/tinyasr')) return Response.json(model)
    return Response.json(json)
  },
) =>
  createApp({
    origin,
    scalar: new Uint8Array([32]),
    access: {
      team: 'example',
      audience: 'test',
      verify: async (value) => (value === headers['cf-access-jwt-assertion'] ? 'reader@example.com' : null),
    },
    speech: { baseUrl: 'http://engine:9000', key: 'upstream-fixture', send },
  })

const recording = () => {
  const data = new FormData()
  data.set('model', 'tinyasr')
  data.set('file', new File(['sample'], 'speech.mp3', { type: 'audio/mpeg' }))
  return data
}

describe('TinyASR Stack reference', () => {
  it('keeps the docs, assets and model endpoints private', async () => {
    const app = fixture()
    for (const path of [
      '/',
      '/docs',
      '/openapi.json',
      '/llms.txt',
      '/assets/scalar-1.89.0.js',
      '/v1/models',
      '/v1/models/tinyasr',
    ]) {
      expect((await app.request(path)).status, path).toBe(401)
      expect((await app.request(path, { headers: { 'cf-access-jwt-assertion': 'invalid' } })).status).toBe(401)
    }
    expect((await app.request(speech, { method: 'POST', headers: { origin }, body: recording() })).status).toBe(401)
    expect((await app.request('/api/health')).status).toBe(200)
  })

  it('opens the local Scalar client and a guide with the same routes', async () => {
    const app = fixture()
    expect((await app.request('/', { headers })).headers.get('location')).toBe('/app/')
    expect((await app.request('/v1', { headers })).headers.get('location')).toBe('/docs')
    const page = await app.request('/docs', { headers })
    const html = await page.text()
    expect(html).toContain('/assets/scalar-1.89.0.js')
    expect(html).not.toContain('cdn.jsdelivr')
    expect(html).not.toContain('upstream-fixture')
    expect(page.headers.get('content-security-policy')).toContain("connect-src 'self'")
    expect(await (await app.request('/llms.txt', { headers })).text()).toContain(speech)
  })

  it('checks examples and all operations against the kit contract', async () => {
    const app = fixture()
    const result = await app.request('/openapi.json', {
      headers: { ...headers, 'x-forwarded-host': 'ignored.example' },
    })
    const doc = await result.json()
    expect(doc.servers[0].url).toBe(origin)
    expect(doc.components.schemas.Recording.properties.file.format).toBe('binary')
    expect(JSON.stringify(doc)).not.toContain('upstream-fixture')
    expect(lintOpenApi(doc)).toEqual([])
    expect(examplesCheck(doc)).toEqual([])
    const form = new Request(origin, { method: 'POST', body: recording() })
    expect(
      await examplesRun(app, doc, {
        headers,
        bodies: {
          ['POST ' + speech]: { body: await form.arrayBuffer(), type: form.headers.get('content-type')! },
        },
      }),
    ).toEqual([])
  })

  it('forwards only the expected upload and the server credential', async () => {
    const send = vi.fn<typeof fetch>(async () => Response.json(json))
    const form = recording()
    form.set('language', 'ar')
    form.append('keywords[]', 'Cairo')
    form.append('keywords[]', 'Nile')
    const result = await fixture(send).request(speech, {
      method: 'POST',
      headers: { ...headers, cookie: 'private=client' },
      body: form,
    })
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual(json)
    const [url, options] = send.mock.calls[0]!
    expect(String(url)).toBe('http://engine:9000' + speech)
    expect(options?.headers).toEqual({ authorization: 'Bearer upstream-fixture' })
    expect(options?.redirect).toBe('error')
    const sent = options?.body as FormData
    expect(sent.get('language')).toBe('ar')
    expect(sent.getAll('keywords[]')).toEqual(['Cairo', 'Nile'])
    expect(await (sent.get('file') as File).text()).toBe('sample')
    expect(result.headers.get('cache-control')).toContain('no-store')
  })

  it('rejects invalid files, oversized requests and cross-site writes before inference', async () => {
    const send = vi.fn<typeof fetch>()
    const app = fixture(send)
    const upload = (body: FormData, site = origin) =>
      app.request(speech, { method: 'POST', body, headers: { ...headers, origin: site } })
    expect((await upload(recording(), 'https://elsewhere.example')).status).toBe(403)
    const form = recording()
    form.set('language', 'invalid')
    expect((await upload(form)).status).toBe(400)
    form.delete('language')
    form.delete('file')
    expect((await upload(form)).status).toBe(400)
    form.set('file', new Blob([new Uint8Array(8 * 1024 * 1024)]), 'big.mp3')
    const encoded = new Request(origin, { method: 'POST', body: form })
    const body = await encoded.arrayBuffer()
    const multipart = { ...headers, 'content-type': encoded.headers.get('content-type')! }
    for (const knownLength of [true, false]) {
      const requestHeaders = new Headers(multipart)
      if (knownLength) requestHeaders.set('content-length', String(body.byteLength))
      const response = await app.request(speech, { method: 'POST', body, headers: requestHeaders })
      expect(response.status).toBe(413)
    }
    expect(send).not.toHaveBeenCalled()
  })

  it('streams text events and never relays upstream error bodies', async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('data: hello\n\n', { headers: { 'content-type': 'text/event-stream' } }))
      .mockResolvedValueOnce(new Response('private failure', { status: 503 }))
    const app = fixture(send)
    const form = recording()
    form.set('stream', 'true')
    const events = await app.request(speech, { method: 'POST', body: form, headers })
    expect(events.headers.get('content-type')).toContain('text/event-stream')
    expect(await events.text()).toBe('data: hello\n\n')
    const failed = await app.request('/v1/models', { headers })
    expect(failed.status).toBe(503)
    expect(await failed.text()).not.toContain('private failure')
  })
})
