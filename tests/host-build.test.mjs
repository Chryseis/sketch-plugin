import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { build } from 'vite'
import { afterEach, expect, it, vi } from 'vitest'
import { createHostConfig } from '../vite.host.config.mjs'
import { loadBuildEnvironment } from '../scripts/environment.mjs'

async function bundle(
  source,
  environment = {
    baseUrl: 'https://host-build.example.test',
    webBaseUrl: 'https://website-build.example.test/app',
  },
) {
  const entry = resolve('tests/host-build-fixture.ts')
  const config = createHostConfig({
    ...(source ? { entry } : {}),
    ...environment,
  })
  if (source)
    config.plugins.push({
      name: 'host-build-fixture',
      resolveId: (id) => (id === entry ? id : null),
      load: (id) => (id === entry ? source : null),
    })
  const result = await build({
    ...config,
    logLevel: 'silent',
    build: { ...config.build, write: false },
  })
  const chunks = [result]
    .flat()
    .flatMap((bundle) => bundle.output)
    .filter((output) => output.type === 'chunk')
  expect(chunks).toHaveLength(1)
  expect(chunks[0].fileName).toBe('commands.js')
  return chunks[0].code
}

it('loads the actual host as CommonJS with only Sketch globals and native imports', async () => {
  const code = await bundle()
  const exported = {}
  const imports = []
  runInNewContext(code, {
    exports: exported,
    NSThread: { mainThread: () => ({ threadDictionary: () => ({}) }) },
    require(id) {
      imports.push(id)
      if (id === 'sketch/dom') return {}
      throw new Error('Unexpected runtime dependency: ' + id)
    },
  })
  expect(imports).toEqual(['sketch/dom'])
  expect(Object.keys(exported).sort()).toEqual(['onRun', 'onSelectionChanged'])
  expect(() => exported.onSelectionChanged()).not.toThrow()
  expect(code).toContain('https://host-build.example.test')
  expect(code).toContain('https://website-build.example.test/app')
  expect(code).not.toMatch(
    /__SKETCH_API_BASE_URL__|__SKETCH_WEB_BASE_URL__|__vite-browser-external/,
  )
})

afterEach(() => vi.unstubAllEnvs())

it.each([
  ['prod', 'https://app.example.test/sketch'],
  ['dev', 'http://localhost:7004'],
])(
  'compiles the %s website into the upload result route',
  async (mode, webBaseUrl) => {
    vi.stubEnv('SKETCH_WEB_BASE_URL', mode === 'prod' ? webBaseUrl : undefined)
    const environment = loadBuildEnvironment(mode)
    const code = await bundle(
      `
    import { uploadResultUrl } from '../src/core/upload/result'
    export const url = uploadResultUrl(
      { projectId: 'returned-project', designId: 'returned-design' },
      __SKETCH_WEB_BASE_URL__,
    )
  `,
      environment,
    )
    const exported = {}
    runInNewContext(code, { exports: exported })
    expect(exported.url).toBe(
      webBaseUrl + '/#/projects/returned-project/designs/returned-design',
    )
  },
)

it('bundles CommonJS dependencies while preserving native Sketch, util and buffer requires', async () => {
  const code = await bundle(`
    import { EventEmitter } from 'events'
    import { setTimeout, clearTimeout } from '@skpm/timers'
    export { default as sketch } from 'sketch/dom'
    export { createFiber } from 'sketch/async'
    export { format } from 'util'
    export { Buffer } from 'buffer'
    export function onRun() {
      const emitter = new EventEmitter()
      let called = 0
      emitter.once('ready', () => called++)
      emitter.emit('ready')
      emitter.emit('ready')
      clearTimeout(setTimeout(() => {}, 10))
      return called
    }
  `)
  const exported = {}
  const native = {
    'sketch/dom': {},
    'sketch/async': { createFiber: () => {} },
    util: { format: () => {} },
    buffer: { Buffer: {} },
  }
  let cancelled = false
  runInNewContext(code, {
    exports: exported,
    coscript: {
      scheduleWithInterval_jsFunction: () => ({
        cancel: () => {
          cancelled = true
        },
      }),
    },
    require(id) {
      if (Object.hasOwn(native, id)) return native[id]
      throw new Error('Unexpected runtime dependency: ' + id)
    },
  })
  expect(exported.onRun()).toBe(1)
  expect(cancelled).toBe(true)
  expect(exported.sketch).toBe(native['sketch/dom'])
  expect(exported.createFiber).toBe(native['sketch/async'].createFiber)
  expect(exported.format).toBe(native.util.format)
  expect(exported.Buffer).toBe(native.buffer.Buffer)
})

it.each(['fs', 'node:fs', 'path', 'os', 'crypto', 'node:events'])(
  'rejects unsupported Node imports instead of emitting a browser stub: %s',
  async (id) => {
    await expect(bundle(`export * from '${id}'`)).rejects.toThrow(
      'Unsupported Node module in Sketch host: ' + id,
    )
  },
)
