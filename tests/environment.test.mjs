import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadBuildEnvironment } from '../scripts/environment.mjs'

beforeEach(() => {
  for (const name of [
    'SKETCH_ENV',
    'SKETCH_API_BASE_URL',
    'SKETCH_WEB_BASE_URL',
  ])
    vi.stubEnv(name, undefined)
})
afterEach(() => vi.unstubAllEnvs())

it('defaults to the local sketch-server and sketch-web endpoints', () => {
  expect(loadBuildEnvironment()).toEqual({
    mode: 'dev',
    baseUrl: 'http://localhost:7001/api',
    webBaseUrl: 'http://localhost:7004',
  })
})

it('requires a real web base configuration for production', () => {
  vi.stubEnv('SKETCH_ENV', 'prod')
  expect(() => loadBuildEnvironment()).toThrow('SKETCH_WEB_BASE_URL')
  vi.stubEnv('SKETCH_WEB_BASE_URL', 'https://website.example.test/app///')
  expect(loadBuildEnvironment()).toEqual({
    mode: 'prod',
    baseUrl: 'https://api.chryseis.cn/api',
    webBaseUrl: 'https://website.example.test/app',
  })
  vi.stubEnv('SKETCH_WEB_BASE_URL', 'http://localhost:7004')
  expect(() => loadBuildEnvironment()).toThrow('SKETCH_WEB_BASE_URL')
})

it.each(['SKETCH_API_BASE_URL', 'SKETCH_WEB_BASE_URL'])(
  'validates URL overrides for %s',
  (name) => {
    vi.stubEnv(name, 'http://127.0.0.1:7001/app/')
    expect(Object.values(loadBuildEnvironment())).toContain(
      'http://127.0.0.1:7001/app',
    )
    for (const value of [
      '',
      'not-a-url',
      'file:///tmp/a',
      'http://remote.example.test',
      'https://user:pass@example.test',
      'https://example.test?token=value',
      'https://example.test/#/projects',
    ]) {
      vi.stubEnv(name, value)
      expect(() => loadBuildEnvironment()).toThrow(name)
    }
  },
)
