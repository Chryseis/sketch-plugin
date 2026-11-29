import { expect, it, vi } from 'vitest'
import { pathToFileURL } from 'node:url'
import { loadPluginPage } from '../src/host/native/plugin-page'

it.each([
  '/Users/test/Library/Application Support/Plugins/SketchUpload.sketchplugin',
  '/Users/test/Downloads/Kit 上传 % #.sketchplugin',
])('preserves the native resource URL under %s', (directory) => {
  const uiDirectory = pathToFileURL(directory + '/Contents/Resources/ui/')
  const resource = {
    absoluteString: vi.fn(() => new URL('index.html', uiDirectory).href),
    URLByDeletingLastPathComponent: () => uiDirectory,
  }
  const plugin = { urlForResourceNamed: vi.fn(() => resource) }
  const webview = { loadFileURL_allowingReadAccessToURL: vi.fn() }

  loadPluginPage(webview, plugin)

  expect(plugin.urlForResourceNamed).toHaveBeenCalledWith('ui/index.html')
  expect(webview.loadFileURL_allowingReadAccessToURL).toHaveBeenCalledWith(
    resource,
    uiDirectory,
  )
  expect(resource.absoluteString).not.toHaveBeenCalled()
})

it('does not navigate when the installed page is missing', () => {
  const plugin = { urlForResourceNamed: () => null }
  const webview = { loadFileURL_allowingReadAccessToURL: vi.fn() }

  expect(() => loadPluginPage(webview, plugin)).toThrow('插件资源缺失')
  expect(webview.loadFileURL_allowingReadAccessToURL).not.toHaveBeenCalled()
})
