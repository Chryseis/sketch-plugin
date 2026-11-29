import { loadEnv } from 'vite'

function normalizeUrl(value, name, allowLoopbackHttp) {
  const url = URL.canParse(value.trim()) ? new URL(value.trim()) : null
  if (
    !url ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' &&
      !(
        allowLoopbackHttp &&
        url.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(url.hostname)
      ))
  )
    throw new Error(
      'Invalid ' + name + ': use HTTPS or a development loopback URL',
    )
  return url.href.replace(/\/+$/, '')
}

export function loadBuildEnvironment(mode = process.env.SKETCH_ENV || 'dev') {
  if (mode !== 'dev' && mode !== 'prod')
    throw new Error('SKETCH_ENV must be dev or prod')
  const { SKETCH_API_BASE_URL, SKETCH_WEB_BASE_URL } = loadEnv(
    mode,
    process.cwd(),
    'SKETCH_',
  )
  const development = mode === 'dev'
  const api =
    SKETCH_API_BASE_URL ??
    (development ? 'http://localhost:7001/api' : 'https://api.chryseis.cn/api')
  const web =
    SKETCH_WEB_BASE_URL ?? (development ? 'http://localhost:7004' : '')
  if (!web.trim()) throw new Error('SKETCH_WEB_BASE_URL is required')
  return {
    mode,
    baseUrl: normalizeUrl(api, 'SKETCH_API_BASE_URL', development),
    webBaseUrl: normalizeUrl(web, 'SKETCH_WEB_BASE_URL', development),
  }
}
