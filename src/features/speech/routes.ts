import { createRoute, z } from '@hono/zod-openapi'
import { problemResponses } from '../../kit/index.js'

export const speechPath = '/v1/audio/transcriptions'
const language = z.enum(['en', 'ar', 'de'])
const modelId = z.enum(['tinyasr', 'whisper-1', 'whisper-small'])
const exampleModel = { id: 'tinyasr', object: 'model', created: 0, owned_by: 'tinyasr-service' }
const model = z
  .object({
    id: modelId,
    object: z.literal('model'),
    created: z.number(),
    owned_by: z.string(),
  })
  .openapi('Model', { description: 'A name accepted by the speech engine.', example: exampleModel })
const models = z.object({ object: z.literal('list'), data: z.array(model) }).openapi('Models', {
  description: 'The available model names.',
  example: { object: 'list', data: [exampleModel, { ...exampleModel, id: 'whisper-1' }] },
})
const transcript = z
  .object({
    text: z.string().describe('Transcribed speech, empty if the recording contains no speech.'),
    usage: z.object({ type: z.literal('duration'), seconds: z.number().int() }),
    task: z.literal('transcribe').optional(),
    language: z.string().optional(),
    duration: z.number().optional(),
    segments: z
      .array(
        z.object({
          id: z.number(),
          start: z.number(),
          end: z.number(),
          text: z.string(),
          speaker: z.string().optional(),
        }),
      )
      .optional(),
    words: z
      .array(z.object({ word: z.string(), start: z.number(), end: z.number(), speaker: z.string().optional() }))
      .optional(),
  })
  .openapi('Transcript', {
    description: 'The transcript and duration. Verbose JSON adds language and timings in seconds.',
    example: { text: 'The train leaves at nine.', usage: { type: 'duration', seconds: 3 } },
  })
const upload = z
  .object({
    file: z
      .custom<File>((value) => value instanceof File && value.size > 0, 'Choose a recording.')
      .openapi({
        type: 'string',
        format: 'binary',
        description: 'Upload an audio or video file. The multipart request must fit in 8 MiB.',
      }),
    model: modelId.openapi({
      description: 'Use tinyasr or its whisper-1 alias for speed, or whisper-small for a local Whisper pass.',
      example: 'tinyasr',
    }),
    language: language.optional().describe('English (en), Arabic (ar) or German (de). Omit to detect one language.'),
    response_format: z.enum(['json', 'verbose_json', 'text', 'srt', 'vtt']).optional().openapi({
      description: 'Choose a transcript or subtitles. Use verbose_json for detailed timings.',
      default: 'json',
    }),
    'timestamp_granularities[]': z
      .array(z.enum(['word', 'segment']))
      .optional()
      .describe('Repeat for both word and segment timings with verbose_json. Defaults to segment.'),
    prompt: z.string().optional().describe('Names and context that can help recognition.'),
    'keywords[]': z.array(z.string()).optional().describe('Repeat for each name or specialist term to prefer.'),
    'languages[]': z
      .array(language)
      .optional()
      .describe('Restrict detection to these languages when language is omitted.'),
    diarize: z
      .enum(['true', 'false'])
      .optional()
      .describe('Label local speaker turns after processing the full recording.'),
    num_speakers: z
      .string()
      .regex(/^(?:[1-9]|1[0-2])$/)
      .optional()
      .describe('Known speaker count (1–12), requires diarize=true.'),
    stream: z.enum(['true', 'false']).optional().openapi({
      description: 'Receive server-sent events after the file uploads. Defaults to false.',
      default: 'false',
    }),
  })
  .strict()
  .openapi('Recording', { description: 'One recording and its transcription options.' })

export const transcribe = createRoute({
  method: 'post',
  path: speechPath,
  operationId: 'transcribeAudio',
  tags: ['Transcription'],
  summary: 'Transcribe a recording',
  description:
    'Upload one recording for a transcript, timed words or subtitles. To try it here, choose **Test Request**, select a file and set the model to **tinyasr**.\n\nFor word timings, choose `verbose_json` and set `timestamp_granularities[]` to `word`. With `stream=true`, each segment arrives as `transcript.text.delta` followed by a final `transcript.text.done` event.',
  request: { body: { required: true, content: { 'multipart/form-data': { schema: upload } } } },
  responses: {
    200: {
      description: 'The requested transcript, subtitles or stream of recognized segments.',
      content: {
        'application/json': { schema: transcript },
        'text/plain': { schema: z.string(), example: 'The train leaves at nine.' },
        'text/event-stream': {
          schema: z.string(),
          example: 'data: {"type":"transcript.text.done","text":"The train leaves at nine."}\n\n',
        },
      },
    },
    ...problemResponses(400, 401, 403, 413, 503),
  },
})

export const listModels = createRoute({
  method: 'get',
  path: '/v1/models',
  operationId: 'listModels',
  tags: ['Models'],
  summary: 'List models',
  description: 'List the available local engines. The whisper-1 alias uses TinyASR.',
  responses: {
    200: { description: 'Model names.', content: { 'application/json': { schema: models } } },
    ...problemResponses(401, 403, 503),
  },
})

export const getModel = createRoute({
  method: 'get',
  path: '/v1/models/{model_id}',
  operationId: 'getModel',
  tags: ['Models'],
  summary: 'Get a model',
  description: 'Look up a model name before sending a recording.',
  request: {
    params: z.object({
      model_id: modelId.openapi({ description: 'The model name from the list.', example: 'tinyasr' }),
    }),
  },
  responses: {
    200: { description: 'One model.', content: { 'application/json': { schema: model } } },
    ...problemResponses(400, 401, 403, 404, 503),
  },
})
