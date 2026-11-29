import { mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createMockServer } from './mock-server.mjs'
import { execFile } from 'node:child_process'
import { build } from 'vite'
import { createHostConfig } from '../vite.host.config.mjs'
const directory = resolve('.artifacts/sketch-smoke')
const stamp = Date.now().toString()
const bundle = directory + '/SketchUploadSmoke-' + stamp + '.sketchplugin'
await mkdir(bundle + '/Contents/Sketch', { recursive: true })
await rm(directory + '/result.json', { force: true })
await rm(directory + '/selected.sketch', { force: true })
await rm(directory + '/text-update.sketch', { force: true })
await build(
  createHostConfig({
    entry: './tests/sketch-smoke.ts',
    outDir: bundle + '/Contents/Sketch',
  }),
)
await writeFile(
  bundle + '/Contents/Sketch/manifest.json',
  JSON.stringify({
    name: 'Sketch Upload native smoke',
    identifier: 'cn.chryseis.sketch-plugin.smoke.' + stamp,
    version: '0.1.0',
    commands: [
      {
        identifier: 'smoke',
        name: 'Smoke',
        script: 'entry.js',
        handler: 'onRun',
      },
    ],
  }),
)
await writeFile(
  bundle + '/Contents/Sketch/entry.js',
  `var sketchCommands = require('./commands.js');\nfunction onRun(context) { sketchCommands.onRun(context); }\n`,
)
const expectedUploads = ['selected.sketch', 'text-update.sketch']
let verifiedUploads = 0
const { server, requests } = createMockServer(async (bytes, { merge }) => {
  const file = expectedUploads[verifiedUploads]
  if (
    !file ||
    merge !== verifiedUploads > 0 ||
    (verifiedUploads === 0 && bytes.length <= 4096)
  )
    return false
  if (!bytes.equals(await readFile(directory + '/' + file))) return false
  verifiedUploads++
  return true
})
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})
const baseUrl = 'http://127.0.0.1:' + server.address().port + '/api'
try {
  const context = JSON.stringify({ output: directory, baseUrl, stamp })
  await new Promise((resolve, reject) => {
    execFile(
      '/Applications/Sketch.app/Contents/Resources/sketchtool/bin/sketchtool',
      [
        'run',
        bundle,
        'smoke',
        '--context=' + context,
        '--without-activating',
        '--timeout=45',
      ],
      { timeout: 60000 },
      (error, stdout, stderr) => {
        if (stdout) console.log(stdout)
        if (stderr) console.error(stderr)
        if (error) reject(error)
        else resolve()
      },
    )
  })
  const deadline = Date.now() + 45000
  let result
  while (Date.now() < deadline) {
    try {
      result = JSON.parse(await readFile(directory + '/result.json', 'utf8'))
      break
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }
  if (!result)
    throw new Error('Sketch did not produce a smoke result within 45 seconds')
  await writeFile(
    directory + '/requests.json',
    JSON.stringify(requests, null, 2),
  )
  console.log(JSON.stringify(result, null, 2))
  if (
    !result.ok ||
    !result.originalPreserved ||
    !result.nativeLogin ||
    !result.redirectRejected ||
    requests.some(({ path }) => path === '/probe') ||
    !result.restoredSession ||
    !result.nativeLogout ||
    !result.overridePresent ||
    !result.nativeUpload ||
    !result.nestedSymbolPresent ||
    verifiedUploads !== expectedUploads.length ||
    !requests.some(
      ({ method, path }) =>
        method === 'POST' && path.endsWith('/versions/uploads'),
    )
  )
    throw new Error('Native smoke failed')
} finally {
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
}
