import { mkdir, lstat, symlink, readlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolve, join } from 'node:path'
const bundle = resolve('dist/SketchUpload.sketchplugin')
await lstat(bundle)
const directory = join(
  homedir(),
  'Library/Application Support/com.bohemiancoding.sketch3/Plugins',
)
await mkdir(directory, { recursive: true })
const destination = join(directory, 'SketchUpload.sketchplugin')
const existing = await lstat(destination).catch(() => null)
if (existing) {
  if (!existing.isSymbolicLink() || (await readlink(destination)) !== bundle)
    throw new Error(
      'An existing plugin is installed at ' +
        destination +
        '; remove it manually before linking this development build.',
    )
} else await symlink(bundle, destination)
console.log('Development plugin:', destination)
