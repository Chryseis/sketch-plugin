import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it.each(['', '?preview=1'])(
  'opens the development UI without a Sketch bridge for search=%s',
  async (search) => {
    const postMessage = vi.fn(() => {
      throw new Error('Sketch bridge is unavailable in the browser')
    })
    vi.stubGlobal('window', { location: { search }, postMessage })
    const { bridge } = await import('../src/ui/shared/bridge-client')
    const state = await bridge.request('bootstrap', {})
    expect(state.document?.selectedIds).toEqual(['board-1', 'board-2'])
    expect(state.user).toBeNull()
    const email = 'user@example.test'
    await bridge.request('requestLoginCode', { email })
    const login = await bridge.request('login', { email, code: '012345' })
    expect(login.user.id).toBe('demo')
    const result = await bridge.request('createProject', {
      name: 'Preview Project',
    })
    expect(result.snapshot.projects).toContainEqual({
      id: result.projectId,
      name: 'Preview Project',
      archived: false,
    })
    expect(postMessage).not.toHaveBeenCalled()
  },
)
