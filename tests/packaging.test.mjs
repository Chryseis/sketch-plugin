import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { TextDecoder } from 'node:util'
import { unzipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'

const script = fileURLToPath(new URL('../scripts/package.mjs', import.meta.url))
const directories = []

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  )
})

async function fixture(version = '9.8.7') {
  const directory = await mkdtemp(join(tmpdir(), 'sketch-packaging-'))
  directories.push(directory)
  await mkdir(join(directory, 'dist'))
  await writeFile(join(directory, 'package.json'), JSON.stringify({ version }))
  return directory
}

async function createPlugin(directory, version = '9.8.7') {
  const sketch = join(
    directory,
    'dist/SketchUpload.sketchplugin/Contents/Sketch',
  )
  await mkdir(sketch, { recursive: true })
  await writeFile(join(sketch, 'manifest.json'), JSON.stringify({ version }))
}

function run(directory) {
  return execFileSync(process.execPath, [script], {
    cwd: directory,
    env: { ...process.env, PATH: '' },
    stdio: 'pipe',
  })
}

it('packages the plugin without system tools and preserves paths and bytes', async () => {
  const directory = await fixture()
  const plugin = join(directory, 'dist/SketchUpload.sketchplugin')
  const expected = {
    'Contents/Sketch/manifest.json': '{"name":"Sketch","version":"9.8.7"}',
    'Contents/Resources/ui/index.html': '<html>Sketch 上传</html>',
    'Contents/Resources/图片 数据.bin': new Uint8Array([0, 255, 128, 13, 10]),
  }
  for (const [path, contents] of Object.entries(expected)) {
    const target = join(plugin, path)
    await mkdir(join(target, '..'), { recursive: true })
    await writeFile(target, contents)
  }
  await mkdir(join(plugin, 'Contents/Resources/empty'), { recursive: true })
  await writeFile(join(directory, 'dist/unrelated.txt'), 'exclude this')
  const output = join(directory, 'dist/SketchUpload-9.8.7.zip')
  await writeFile(output, 'stale archive')

  expect(run(directory).toString()).toContain(
    'Packaged dist/SketchUpload-9.8.7.zip',
  )
  const archive = unzipSync(await readFile(output))
  expect(
    Object.keys(archive).every((path) =>
      path.startsWith('SketchUpload.sketchplugin/'),
    ),
  ).toBe(true)
  expect(
    Object.keys(archive)
      .filter((path) => !path.endsWith('/'))
      .sort(),
  ).toEqual(
    Object.keys(expected)
      .map((path) => 'SketchUpload.sketchplugin/' + path)
      .sort(),
  )
  for (const path of Object.keys(expected)) {
    expect(archive['SketchUpload.sketchplugin/' + path]).toEqual(
      new Uint8Array(await readFile(join(plugin, path))),
    )
  }
  expect(
    archive['SketchUpload.sketchplugin/Contents/Resources/empty/'],
  ).toHaveLength(0)
})

it('fails without leaving a stale archive when the plugin is missing', async () => {
  const directory = await fixture()
  const output = join(directory, 'dist/SketchUpload-9.8.7.zip')
  await writeFile(output, 'stale archive')

  expect(() => run(directory)).toThrow()
  await expect(readFile(output)).rejects.toMatchObject({ code: 'ENOENT' })
})

it.each(['1.2.3', '2.0.0-beta.1'])(
  'uses package.json version %s for the archive and embedded manifest',
  async (version) => {
    const directory = await fixture(version)
    await createPlugin(directory, version)
    const output = run(directory).toString()

    expect(output).toContain(`Packaged dist/SketchUpload-${version}.zip`)
    const archive = unzipSync(
      await readFile(join(directory, `dist/SketchUpload-${version}.zip`)),
    )
    expect(
      JSON.parse(
        new TextDecoder().decode(
          archive['SketchUpload.sketchplugin/Contents/Sketch/manifest.json'],
        ),
      ).version,
    ).toBe(version)
  },
)

it('rejects a stale build after the package version changes', async () => {
  const directory = await fixture()
  await createPlugin(directory, '9.8.6')
  const output = join(directory, 'dist/SketchUpload-9.8.7.zip')
  await writeFile(output, 'stale archive')

  expect(() => run(directory)).toThrow(
    'Plugin version does not match package.json',
  )
  await expect(readFile(output)).rejects.toMatchObject({ code: 'ENOENT' })
})
