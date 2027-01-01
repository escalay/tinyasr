import { Hono } from 'hono'
import brand from '../brand/brand.js'
import { BRAND_ASSETS } from './brand.gen.js'
import {
  createAgentApi,
  createBrand,
  endpointsMarkdown,
  problemResponse,
  serveFrontDoor,
  type AccessOptions,
  type OpenApiDoc,
} from './kit/index.js'
import { registerSpeech, type SpeechServer } from './features/speech/index.js'
import { speechPath } from './features/speech/routes.js'
import { isLoopback } from './config.js'

type Options = {
  access?: AccessOptions
  speech: SpeechServer
  origin: string
  scalar: Uint8Array<ArrayBuffer>
}

const intro = `Turn speech into text, timed words or subtitles. TinyASR processes one language per recording on your server.

[Open live transcription](/app/) to use your microphone or upload a file in English, Arabic or German.

[Transcribe a recording](#tag/transcription/POST/v1/audio/transcriptions) with **Test Request**. The browser handles authentication automatically when Cloudflare Access is enabled.

Requests can be up to **8 MiB**. Split longer recordings at a pause. The microphone sends short clips automatically.`

export const createApp = ({ access, speech, origin, scalar }: Options) => {
  const api = createAgentApi({
    title: brand.title,
    version: '0.1.0',
    description: intro,
    brand: createBrand(brand, BRAND_ASSETS),
    private: true,
    home: 'app',
    address: access ? { header: 'cf-connecting-ip' } : 'socket',
    auth: { realm: brand.name, keys: new Map(), access, open: access ? [] : ['/*'] },
    guards: { skip: [speechPath] },
    bodyLimit: 8 * 1024 * 1024,
    tags: [
      { name: 'Transcription', description: 'Choose a recording and the output you need.' },
      { name: 'Models', description: 'Check the names this deployment accepts.' },
    ],
    scalar: {
      cdn: '/assets/scalar-1.89.0.js',
      theme: 'default',
      pageTitle: `${brand.title} | Speech to text`,
      telemetry: false,
      withDefaultFonts: false,
      showDeveloperTools: 'never',
      hideClientButton: true,
      hideModels: true,
      persistAuth: false,
      agent: { disabled: true },
      mcp: { disabled: true },
      defaultOpenAllTags: true,
      customCss: `
        :root { --scalar-font: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        .light-mode {
          --scalar-color-accent: #086958; --scalar-background-accent: #ddf6ee;
          --scalar-sidebar-background-1: #f5f8f7; --scalar-sidebar-item-active-color: #065649;
          --scalar-sidebar-item-active-background: #d7f0e9; --scalar-color-1: #142a26;
        }
        .dark-mode {
          --scalar-color-accent: #78ebcc; --scalar-background-accent: #163d34;
          --scalar-sidebar-background-1: #101b1a; --scalar-sidebar-item-active-color: #83f0d2;
          --scalar-sidebar-item-active-background: #173c34;
        }
        .section-header { letter-spacing: -.025em; }
        .scalar-app .section { padding-block: clamp(26px, 3.2vw, 48px); }
        .scalar-app .introduction-section h1 {
          display: flex; align-items: center; gap: 12px; font-size: 32px; letter-spacing: -.04em;
        }
        .scalar-app .introduction-section h1::before {
          content: ""; width: 40px; height: 40px; border-radius: 10px;
          background: url('/icon.svg') center / contain no-repeat;
        }
        .scalar-app .scalar-reference-intro-auth { display: none; }
        .scalar-app .introduction-description { line-height: 1.65; }
      `,
    },
  })

  api.get('/assets/scalar-1.89.0.js', (c) =>
    c.body(scalar, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'private, max-age=86400',
    }),
  )
  api.get('/v1', (c) => c.redirect('/docs', 302))
  api.get('/llms.txt', async (c) => {
    const response = await api.request(origin + '/openapi.json', { headers: c.req.raw.headers })
    if (!response.ok) return response
    const spec = (await response.json()) as OpenApiDoc
    return c.text(`# ${brand.title}\n\n${intro}\n\n${endpointsMarkdown(spec)}\n`)
  })
  registerSpeech(api, speech)
  if (!serveFrontDoor(api, { dir: 'dist/site', private: true }))
    throw new Error('Build the browser app with pnpm build:web before starting the server.')

  const app = new Hono()
  const site = new URL(origin)
  app.use('*', async (c, next) => {
    const requested = new URL(c.req.url)
    if (!access && (!isLoopback(requested.hostname) || (requested.port !== site.port && c.req.path !== '/api/health')))
      return problemResponse(c, 'forbidden', { detail: 'Use the configured localhost port.' })
    const target = access ? site : requested
    c.req.raw.headers.set('x-forwarded-host', target.host)
    c.req.raw.headers.set('x-forwarded-proto', target.protocol.slice(0, -1))
    const source = c.req.header('origin')
    if (c.req.method === 'POST' && ((source !== undefined && source !== target.origin) || (access && !source)))
      return problemResponse(c, 'forbidden', { detail: `Send the request from the ${brand.title} site.` })
    await next()
    if (c.req.path.startsWith('/v1')) c.header('cache-control', 'private, no-store')
    if (c.req.path.startsWith('/app/')) {
      c.header('permissions-policy', 'microphone=(self), camera=()')
      c.header(
        'content-security-policy',
        "default-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      )
    }
    if (c.req.path === '/docs')
      c.header(
        'content-security-policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      )
  })
  app.route('/', api)
  return app
}
