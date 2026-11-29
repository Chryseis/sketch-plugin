import { watch } from 'node:fs'
import { execFile } from 'node:child_process'
process.env.SKETCH_ENV ||= 'dev'
let running = false,
  pending = false
function build() {
  if (running) {
    pending = true
    return
  }
  running = true
  execFile(process.execPath, ['scripts/build.mjs'], (error, stdout, stderr) => {
    console.log(stdout)
    if (stderr) console.error(stderr)
    if (error) console.error('Build failed')
    running = false
    if (pending) {
      pending = false
      build()
    }
  })
}
build()
watch('src', { recursive: true }, build)
watch('.', (event, filename) => {
  if (
    filename &&
    (/^\.env(?:\.|$)/.test(filename) || filename === 'package.json')
  )
    build()
})
console.log(
  'Watching src (' +
    process.env.SKETCH_ENV +
    '); restart Sketch after host changes.',
)
