import { readFile } from 'node:fs/promises'
import { build } from 'vite'
import { afterEach, expect, it, vi } from 'vitest'
import uiConfig from '../vite.config.mjs'

afterEach(() => vi.unstubAllEnvs())

it('compiles the package version into the UI without a runtime metadata import', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  const { version } = JSON.parse(await readFile('package.json', 'utf8'))
  const result = await build({
    ...uiConfig,
    configFile: false,
    logLevel: 'silent',
    build: { ...uiConfig.build, write: false },
  })
  const code = [result]
    .flat()
    .flatMap((bundle) => bundle.output)
    .filter((output) => output.type === 'chunk')
    .map((chunk) => chunk.code)
    .join('\n')

  expect(code).toContain(JSON.stringify(version))
  expect(code).not.toMatch(/__SKETCH_PLUGIN_VERSION__|package\.json|node:fs/)
  expect(code.includes('project-demo')).toBe(false)
  const html = [result]
    .flat()
    .flatMap((bundle) => bundle.output)
    .find(
      (output) => output.type === 'asset' && output.fileName === 'index.html',
    )
  expect(String(html.source)).toContain("connect-src 'none'")
  expect(String(html.source)).not.toContain("connect-src 'self' ws:")
})
