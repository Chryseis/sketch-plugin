import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { loadPackageMetadata } from './version.mjs'

async function readDirectory(directory) {
  const files = Object.create(null)
  const entries = await readdir(directory, { withFileTypes: true })
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files[entry.name] = await readDirectory(path)
    else if (entry.isFile()) files[entry.name] = await readFile(path)
    else throw new Error('Unsupported package entry: ' + path)
  }
  return files
}

const pluginName = 'SketchUpload.sketchplugin'
const { version, archiveName } = loadPackageMetadata()
const outputPath = join('dist', archiveName)
await rm(outputPath, { force: true })
const manifest = JSON.parse(
  await readFile(
    join('dist', pluginName, 'Contents/Sketch/manifest.json'),
    'utf8',
  ),
)
if (manifest.version !== version)
  throw new Error(
    'Plugin version does not match package.json; rebuild before packaging.',
  )
const files = await readDirectory(join('dist', pluginName))
await writeFile(outputPath, zipSync({ [pluginName]: files }))
console.log('Packaged ' + outputPath)
