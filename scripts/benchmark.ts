import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'

const [, , folder, model] = process.argv
if (!folder || !model) throw Error('Usage: node scripts/benchmark.ts <folder> <model>')
const cloud = ['openai/gpt-transcribe', 'elevenlabs/scribe-v2'].includes(model)
if (!cloud && !['tinyasr', 'whisper-small'].includes(model)) throw Error('Choose a supported benchmark model.')
if (cloud && !process.argv.includes('--allow-paid'))
  throw Error('Use --allow-paid to send synthetic clips to OpenRouter.')
const endpoint = cloud
  ? 'https://openrouter.ai/api/v1/audio/transcriptions'
  : (process.env.BENCH_ORIGIN || 'http://127.0.0.1:8080') + '/v1/audio/transcriptions'
const key = cloud ? process.env.OPENROUTER_API_KEY : undefined
if (cloud && !key) throw Error('Cloud benchmark requires an explicit benchmark key.')
const clips = JSON.parse(readFileSync(join(folder, 'cases.json'), 'utf8')) as {
  name: string
  language: string
  text: string
  seconds: number
}[]
if (clips.length > 12 || clips.reduce((n, c) => n + c.seconds, 0) > 120)
  throw Error('Use the short synthetic set only.')
const tokens = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFC')
    .replace(/[\u064b-\u065f]/gu, '')
    .replace(/[أإآ]/gu, 'ا')
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
const score = (reference: string, hypothesis: string) => {
  const a = tokens(reference),
    b = tokens(hypothesis)
  let prev = Array.from({ length: b.length + 1 }, (_, i) => ({ errors: i, deleted: 0 }))
  for (const token of a) {
    const row = [{ errors: prev[0]!.errors + 1, deleted: prev[0]!.deleted + 1 }]
    for (const [j, word] of b.entries()) {
      const diag = prev[j]!,
        up = prev[j + 1]!,
        left = row[j]!
      row.push(
        [
          { errors: diag.errors + Number(token !== word), deleted: diag.deleted },
          { errors: up.errors + 1, deleted: up.deleted + 1 },
          { errors: left.errors + 1, deleted: left.deleted },
        ].sort((x, y) => x.errors - y.errors)[0]!,
      )
    }
    prev = row
  }
  return { words: a.length, ...prev.at(-1)! }
}
for (const clip of clips) {
  if (!/^(en|ar|de|mix)[012]$/.test(clip.name)) throw Error('Unexpected sample')
  const out = join(folder, model.replace('/', '-') + '-' + clip.name + '.json')
  if (existsSync(out)) continue
  const form = new FormData()
  form.set('model', model)
  form.set('file', new Blob([readFileSync(join(folder, clip.name + '.wav'))], { type: 'audio/wav' }), 'sample.wav')
  if (clip.language !== 'mixed') form.set('language', clip.language)
  const t = performance.now()
  const res = await fetch(endpoint, {
    method: 'POST',
    body: form,
    headers: key ? { authorization: 'Bearer ' + key } : {},
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
  })
  const answer = (await res.json()) as { text: string; usage?: { cost: number }; error?: { message: string } }
  if (!res.ok || typeof answer.text !== 'string')
    throw Error('HTTP ' + res.status + ' ' + answer.error?.message?.slice(0, 120))
  const metrics = {
    model,
    name: clip.name,
    language: clip.language,
    seconds: clip.seconds,
    ms: Math.round(performance.now() - t),
    usd: answer.usage?.cost,
    ...score(clip.text, answer.text),
  }
  writeFileSync(out, JSON.stringify(metrics))
  console.log(metrics.name, metrics.errors, metrics.words, metrics.ms)
}
