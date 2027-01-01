import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { configOf } from '../src/config.js'

const localApp = () => {
  const config = configOf({ TINYASR_URL: 'http://engine:9000/' })
  const send = vi.fn<typeof fetch>(async () => Response.json({ text: 'Good morning.' }))
  const app = createApp({ ...config, speech: { ...config.speech, send }, scalar: new Uint8Array() })
  return { app, send }
}

describe('Standalone setup', () => {
  it('uses the same product name across the app, reference, manifest and guide', async () => {
    const { app } = localApp()
    const base = 'http://localhost:8080'
    for (const path of ['/app/', '/docs', '/llms.txt']) {
      const response = await app.request(base + path)
      expect(await response.text()).toContain('TinyASR Stack')
    }
    const manifest = await (await app.request(base + '/site.webmanifest')).json()
    expect(manifest.name).toBe('TinyASR Stack')
    const spec = await (await app.request(base + '/openapi.json')).json()
    expect(spec.info.title).toBe('TinyASR Stack')
    expect(spec.components.schemas.Recording.properties.model.enum).toEqual(['tinyasr', 'whisper-1', 'whisper-small'])
  })

  it('opens the recorder and API without a sign-in on loopback', async () => {
    const { app } = localApp()
    for (const host of ['localhost', '127.0.0.1']) {
      const base = 'http://' + host + ':8080'
      expect((await app.request(base)).headers.get('location')).toBe('/app/')
      expect((await app.request(base + '/app/')).status).toBe(200)
      expect((await app.request(base + '/docs')).status).toBe(200)
      const spec = await (await app.request(base + '/openapi.json')).json()
      expect(spec.security).toEqual([])
      expect(spec.servers[0].url).toBe(base)
      expect(JSON.stringify(spec)).not.toContain('CF_Authorization')
    }
  })

  it('allows curl and the local web app to upload audio without a dummy key', async () => {
    const { app, send } = localApp()
    const base = 'http://localhost:8080'
    for (const browser of [true, false]) {
      const body = new FormData()
      body.append('file', new File(['recording'], 'sample.wav'))
      body.append('model', 'tinyasr')
      const headers = new Headers()
      if (browser) headers.set('origin', base)
      const result = await app.request(base + '/v1/audio/transcriptions', { method: 'POST', headers, body })
      expect(result.status).toBe(200)
      expect(send).toHaveBeenLastCalledWith(
        'http://engine:9000/v1/audio/transcriptions',
        expect.objectContaining({ headers: {} }),
      )
    }
  })

  it('refuses other site origins, hostnames and ports in local mode', async () => {
    const { app, send } = localApp()
    expect((await app.request('http://remote.example.org:8080/docs')).status).toBe(403)
    expect((await app.request('http://localhost:8089/docs')).status).toBe(403)
    const result = await app.request('http://localhost:8080/v1/audio/transcriptions', {
      method: 'POST',
      headers: { origin: 'https://other.example.com' },
    })
    expect(result.status).toBe(403)
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    { AUTH_MODE: 'unknown' },
    { ACCESS_TEAM: 'example' },
    { ACCESS_AUD: 'someone' },
    { PUBLIC_ORIGIN: 'https://voice.example.org' },
    { TINYASR_URL: 'ftp://invalid.example' },
    { TINYASR_URL: 'http://engine:9000/v1' },
    { TINYASR_URL: 'http://user:pass@example.com' },
    { AUTH_MODE: 'access' },
    { AUTH_MODE: 'access', ACCESS_TEAM: 'example', ACCESS_AUD: 'id' },
    { AUTH_MODE: 'access', ACCESS_TEAM: 'example', PUBLIC_ORIGIN: 'https://voice.example.org' },
  ])('refuses inconsistent settings %#', (settings) => {
    expect(() => configOf(settings)).toThrow(/AUTH_MODE|TINYASR_URL|Access mode/)
  })

  it('requires an authenticated caller when the Access deployment is configured', async () => {
    const config = configOf({
      AUTH_MODE: 'access',
      ACCESS_TEAM: 'example',
      ACCESS_AUD: 'id',
      PUBLIC_ORIGIN: 'https://voice.example.org',
    })
    const app = createApp({
      ...config,
      scalar: new Uint8Array(),
      speech: { ...config.speech, send: vi.fn<typeof fetch>() },
    })
    expect((await app.request('/app/')).status).toBe(401)
    expect((await app.request('/v1/models')).status).toBe(401)
    expect((await app.request('/api/health')).status).toBe(200)
  })
})
