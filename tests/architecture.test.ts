import { it, expect } from 'vitest'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory()
        ? files(join(directory, entry.name))
        : Promise.resolve([join(directory, entry.name)]),
    ),
  )
  return nested.flat()
}
it('keeps portable modules and UI independent from native adapters', async () => {
  for (const directory of ['src/core', 'src/contracts', 'src/ui'])
    for (const file of await files(directory)) {
      if (!/\.tsx?$/.test(file)) continue
      const source = await readFile(file, 'utf8')
      const imports = Array.from(
        source.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/g),
        (match) => match[1],
      )
      for (const module of imports) {
        expect(module, file).not.toMatch(/(?:host|sketch|node:|@skpm)/)
        if (directory !== 'src/ui') expect(module, file).not.toMatch(/react/)
      }
    }
})

it('enumerates page children without the native recursive canvas frame query', async () => {
  const source = await readFile('src/host/sketch/document-adapter.ts', 'utf8')
  const topBoards = source.slice(
    source.indexOf('function topBoards('),
    source.indexOf('function detach('),
  )
  expect(topBoards).toContain('page.layers.filter')
  expect(topBoards).not.toMatch(/page\.canvasLevelFrames|sketch\.find\(/)
})
