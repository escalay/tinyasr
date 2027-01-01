const serviceOrigin = (name: string, value: string) => {
  const url = new URL(value)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error(`${name} must be an HTTP(S) origin without a path, credentials or query.`)
  return url
}

export const isLoopback = (hostname: string) => ['localhost', '127.0.0.1', '[::1]'].includes(hostname)

export const configOf = (env: NodeJS.ProcessEnv) => {
  const mode = env.AUTH_MODE ?? 'local'
  const site = serviceOrigin('PUBLIC_ORIGIN', env.PUBLIC_ORIGIN || 'http://localhost:8080')
  const engine = serviceOrigin('TINYASR_URL', env.TINYASR_URL || 'http://127.0.0.1:9000')
  const workerUrl = env.SPEECH_WORKER_URL ? serviceOrigin('SPEECH_WORKER_URL', env.SPEECH_WORKER_URL).origin : undefined
  const speech = { baseUrl: engine.origin, workerUrl, key: env.TINYASR_API_KEY || undefined }
  const team = env.ACCESS_TEAM?.trim()
  const audience = env.ACCESS_AUD?.trim()
  if (mode === 'local') {
    if (team || audience || !isLoopback(site.hostname) || site.protocol !== 'http:')
      throw new Error(
        'Local mode needs an HTTP loopback origin and no Access settings. For HTTPS use AUTH_MODE=access.',
      )
    return { origin: site.origin, speech, access: undefined }
  }
  if (mode !== 'access') throw new Error('AUTH_MODE must be local or access.')
  if (!team || !/^[a-z0-9][a-z0-9-]*$/.test(team) || !audience || site.protocol !== 'https:')
    throw new Error('Access mode requires an HTTPS PUBLIC_ORIGIN, ACCESS_TEAM and ACCESS_AUD.')
  return { origin: site.origin, speech, access: { team, audience } }
}
