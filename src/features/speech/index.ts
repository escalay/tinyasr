import type { OpenAPIHono } from '@hono/zod-openapi'
import { ProblemError } from '../../kit/index.js'
import { getModel, listModels, speechPath, transcribe } from './routes.js'

export type SpeechServer = {
  baseUrl: string
  workerUrl?: string
  key?: string
  send: typeof fetch
}

export const registerSpeech = (app: OpenAPIHono, server: SpeechServer) => {
  const whisper = { id: 'whisper-small' as const, object: 'model' as const, created: 0, owned_by: 'faster-whisper' }
  const request = async (path: string, form?: FormData, origin = server.baseUrl) => {
    const response = await server
      .send(origin + path, {
        method: form ? 'POST' : 'GET',
        headers: server.key ? { authorization: 'Bearer ' + server.key } : {},
        body: form,
        redirect: 'error',
        signal: AbortSignal.timeout(origin === server.workerUrl ? 600_000 : 240_000),
      })
      .catch(() => undefined)
    if (!response?.ok) {
      await response?.body?.cancel()
      if (response?.status === 404) throw new ProblemError('not_found', { detail: 'Choose a model from /v1/models.' })
      if (response?.status === 413)
        throw new ProblemError('payload_too_large', { detail: 'Upload a smaller recording.' })
      if (response?.status === 400 || response?.status === 422)
        throw new ProblemError('bad_request', { detail: 'Check the file format and speech options.' })
      throw new ProblemError('upstream', { detail: 'TinyASR could not answer. Retry in 30 seconds.' })
    }
    const type = response.headers.get('content-type')?.split(';')[0]
    if (!type || !['application/json', 'text/plain', 'text/event-stream'].includes(type)) {
      await response.body?.cancel()
      throw new ProblemError('upstream', { detail: 'Unexpected response format from TinyASR.' })
    }
    return new Response(response.body, {
      headers: {
        'content-type': type + '; charset=utf-8',
        'cache-control': 'private, no-store',
        'x-accel-buffering': 'no',
      },
    })
  }
  app.openapi(listModels, async (c) => {
    const data = await (await request(listModels.path)).json()
    const models = listModels.responses[200].content['application/json'].schema.parse(data)
    if (server.workerUrl) models.data.push(whisper)
    return c.json(models, 200)
  })
  app.openapi(getModel, async (c) => {
    if (c.req.valid('param').model_id === whisper.id) {
      if (!server.workerUrl) throw new ProblemError('not_found', { detail: 'Whisper is not configured.' })
      return c.json(whisper, 200)
    }
    const data = await (await request('/v1/models/' + c.req.valid('param').model_id)).json()
    return c.json(getModel.responses[200].content['application/json'].schema.parse(data), 200)
  })
  app.openapi(transcribe, async (c) => {
    const form = await c.req.formData()
    const labels = form.get('diarize') === 'true'
    if (!labels && form.has('num_speakers'))
      throw new ProblemError('bad_request', { detail: 'Set diarize=true with num_speakers.' })
    if (labels || form.get('model') === whisper.id) {
      if (!server.workerUrl)
        throw new ProblemError('unavailable', { detail: 'Configure the speech worker for Whisper or speaker labels.' })
      if (form.has('languages[]') || form.has('keywords[]'))
        throw new ProblemError('bad_request', { detail: 'Use language and prompt for the speech worker.' })
      return request(speechPath, form, server.workerUrl)
    }
    return request(speechPath, form)
  })
}
