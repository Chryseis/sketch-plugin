import { rm, mkdir, writeFile, readFile, readdir } from 'node:fs/promises'
import { build } from 'vite'
import { createHostConfig } from '../vite.host.config.mjs'
import { loadBuildEnvironment } from './environment.mjs'
import { loadPackageMetadata } from './version.mjs'
const environment = loadBuildEnvironment()
const { version } = loadPackageMetadata()
await rm('dist', { recursive: true, force: true })
await mkdir('dist/SketchUpload.sketchplugin/Contents/Sketch', {
  recursive: true,
})
await build({ mode: environment.mode })
const htmlPath =
  'dist/SketchUpload.sketchplugin/Contents/Resources/ui/index.html'
await writeFile(
  htmlPath,
  (await readFile(htmlPath, 'utf8'))
    .replace('type="module" crossorigin', 'defer')
    .replace(/ crossorigin/g, ''),
)
await build({
  ...createHostConfig({
    baseUrl: environment.baseUrl,
    webBaseUrl: environment.webBaseUrl,
  }),
  mode: environment.mode,
})
const manifest = JSON.parse(await readFile('src/host/manifest.json', 'utf8'))
await writeFile(
  'dist/SketchUpload.sketchplugin/Contents/Sketch/manifest.json',
  JSON.stringify({ ...manifest, version }, null, 2) + '\n',
)
await writeFile(
  'dist/SketchUpload.sketchplugin/Contents/Sketch/entry.js',
  `var kitCommands = require('./commands.js');\nfunction onRun(context) { kitCommands.onRun(context); }\nfunction onSelectionChanged(context) { kitCommands.onSelectionChanged(context); }\n`,
)
console.log('Built dist/SketchUpload.sketchplugin (' + environment.mode + ')')

// Preserve the notices of all production dependencies bundled in this plugin.
const lock = JSON.parse(await readFile('package-lock.json', 'utf8'))
const notices = ['Sketch Upload Plugin — Third-party notices\n']
for (const [directory, info] of Object.entries(lock.packages)) {
  if (!directory.startsWith('node_modules/') || info.dev || info.optional)
    continue
  const names = await readdir(directory).catch(() => [])
  const license = names.find((name) =>
    /^(license|licence|copying)(\.|$)/i.test(name),
  )
  const text = license
    ? await readFile(directory + '/' + license, 'utf8')
    : 'License: ' + (info.license || 'See package metadata')
  notices.push(
    directory.replace(/^node_modules\//, '') + '@' + info.version + '\n' + text,
  )
}
await writeFile(
  'dist/SketchUpload.sketchplugin/Contents/Resources/THIRD_PARTY_NOTICES.txt',
  notices.join('\n\n---\n\n'),
)
