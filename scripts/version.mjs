import { readFileSync } from 'node:fs'

export function loadPackageMetadata() {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  return { version, archiveName: `SketchUpload-${version}.zip` }
}
