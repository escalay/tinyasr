import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { wav } from '../web/audio/wav.ts'

const base = 'http://127.0.0.1:' + (process.env.TINYASR_PORT || '8080')
const check = async (path: string, init?: RequestInit) => {
  const response = await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(60000), ...init })
  assert.equal(response.status, 200, path + ' returned HTTP ' + response.status)
  return response
}

assert.equal((await (await check('/api/health')).json()).status, 'ok')
assert.match(await (await check('/app/')).text(), /Live transcription \| TinyASR Stack/)
assert.match(await (await check('/docs')).text(), /openapi\.json/)
assert.equal((await (await check('/v1/models/tinyasr')).json()).id, 'tinyasr')
const spec = await (await check('/openapi.json')).json()
assert.equal(spec.info.title, 'TinyASR Stack')
assert.ok(spec.paths['/v1/audio/transcriptions'].post)
assert.deepEqual(spec.security, [])

assert.equal((await (await check('/v1/models/whisper-small')).json()).id, 'whisper-small')
const file = process.argv[2]
const audio = file ? new Blob([new Uint8Array(await readFile(file))]) : wav([new Float32Array(16000)], 16000)
const form = new FormData()
form.set('file', audio, file ? basename(file) : 'silence.wav')
for (const model of ['tinyasr', 'whisper-small']) {
  form.set('model', model)
  if (model === 'whisper-small') form.set('diarize', 'true')
  form.set('language', 'en')
  form.set('stream', 'true')
  const response = await check('/v1/audio/transcriptions', {
    body: form,
    method: 'POST',
    headers: { origin: base },
    signal: AbortSignal.timeout(240000),
  })
  assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/)
  const events = (await response.text())
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => JSON.parse(line.slice(5)))
  assert.equal(events.at(-1)?.type, 'transcript.text.done')
  assert.equal(typeof events.at(-1).text, 'string')
  if (file) {
    assert.ok(events.some((event) => event.type === 'transcript.text.delta'))
    assert.ok(events.at(-1).text.trim())
  }
  console.log(model, 'transcription passed. Stream events:', events.length)
}
