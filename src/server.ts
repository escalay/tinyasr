import { readFileSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { configOf } from './config.js'

const config = configOf(process.env)

const bundle = import.meta.url.endsWith('.ts')
  ? '../node_modules/@scalar/api-reference/dist/browser/standalone.js'
  : '../scalar.js'
const app = createApp({
  ...config,
  speech: { ...config.speech, send: fetch },
  scalar: new Uint8Array(readFileSync(new URL(bundle, import.meta.url))),
})
serve({ fetch: app.fetch, hostname: process.env.LISTEN_HOST || '127.0.0.1', port: 8080 })
