import { afterEach, expect, it, vi } from 'vitest'
import { openBrowser } from '../src/host/native/browser'

afterEach(() => vi.unstubAllGlobals())

it('opens the result in the default system browser through NSWorkspace', () => {
  const nativeUrl = {},
    openURL = vi.fn(() => true)
  vi.stubGlobal('NSURL', { URLWithString: vi.fn(() => nativeUrl) })
  vi.stubGlobal('NSWorkspace', { sharedWorkspace: () => ({ openURL }) })
  openBrowser('https://staging.example.test/sketch/#/projects/p/designs/d')
  expect(openURL).toHaveBeenCalledWith(nativeUrl)
})

it('reports native browser failures so the result page can offer another attempt', () => {
  vi.stubGlobal('NSURL', { URLWithString: () => ({}) })
  vi.stubGlobal('NSWorkspace', {
    sharedWorkspace: () => ({ openURL: () => false }),
  })
  expect(() => openBrowser('https://example.test')).toThrow('无法打开浏览器')
})
