import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { HttpRequest, HttpResponse } from '../src/host/api/sketch-client'
import { ApiError } from '../src/host/api/sketch-client'
import { PluginApplication } from '../src/host/application/plugin-application'
import { editableProjects } from '../src/core/selection/rules'

const ports = vi.hoisted(() => ({
  values: new Map<string, string>(),
  send: vi.fn<(request: HttpRequest) => Promise<HttpResponse>>(),
  read: vi.fn<(base: string) => string | null>(),
  write: vi.fn<(base: string, token: string) => void>(),
  remove: vi.fn<(base: string) => void>(),
  openBrowser: vi.fn<(url: string) => void>(),
}))
vi.mock('../src/host/native/browser', () => ({
  openBrowser: (url: string) => ports.openBrowser(url),
}))
vi.mock('../src/host/native/http', () => ({
  NativeHttpTransport: class {
    send(request: HttpRequest) {
      return ports.send(request)
    }
    close() {}
  },
}))
vi.mock('../src/host/native/session-store', () => ({
  KeychainSessionStore: class {
    read(base: string) {
      return ports.read(base)
    }
    write(base: string, token: string) {
      ports.write(base, token)
    }
    remove(base: string) {
      ports.remove(base)
    }
  },
}))
vi.mock('../src/host/native/files', () => ({
  nativeFiles: { slice: vi.fn(), remove: vi.fn() },
}))
vi.mock('../src/host/native/timing', () => ({ wait: vi.fn() }))
vi.mock('../src/host/sketch/document-adapter', () => ({
  SketchDocumentAdapter: class {
    suppressSelection = false
    current() {
      return null
    }
  },
}))

const base = 'https://staging.example.test/api'
const credentials = { email: 'member@example.test', code: '012345' }
const cookie = '__Host-sketch_session=' + 'A'.repeat(43)
const user = { id: 'fixture-user', name: 'Fixture', active: true }
const success = (result: unknown): HttpResponse => ({
  status: 200,
  body: result,
})
const respond = async (request: HttpRequest): Promise<HttpResponse> => {
  if (request.url.endsWith('/auth/login'))
    return { status: 200, body: { authenticated: true }, sessionCookie: cookie }
  if (request.url.endsWith('/auth/code'))
    return { status: 202, body: { accepted: true } }
  if (request.url.endsWith('/sketch/me')) return success(user)
  return success({ projects: [], members: [], designs: [] })
}
const apps = new Set<PluginApplication>()
function app() {
  const instance = new PluginApplication()
  apps.add(instance)
  return instance
}
async function restored(instance: PluginApplication) {
  await vi.waitFor(() => expect(instance.state.restoringSession).toBe(false))
}
beforeEach(() => {
  vi.stubGlobal('__SKETCH_API_BASE_URL__', base)
  vi.stubGlobal(
    '__SKETCH_WEB_BASE_URL__',
    'https://staging.example.test/sketch',
  )
  ports.values.clear()
  ports.send.mockReset().mockImplementation(respond)
  ports.read
    .mockReset()
    .mockImplementation((url) => ports.values.get(url) || null)
  ports.write.mockReset().mockImplementation((url, token) => {
    ports.values.set(url, token)
  })
  ports.remove.mockReset().mockImplementation((url) => {
    ports.values.delete(url)
  })
  ports.openBrowser.mockReset()
})
afterEach(() => {
  for (const instance of apps) instance.dispose()
  apps.clear()
  vi.unstubAllGlobals()
})

it('deduplicates repeated bootstrap restoration and publishes only verified identity', async () => {
  ports.values.set(base, cookie)
  let resolve!: (response: HttpResponse) => void
  ports.send.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const instance = app()
  await instance.execute({ id: '1', command: 'bootstrap', payload: {} })
  await instance.execute({ id: '2', command: 'bootstrap', payload: {} })
  expect(ports.read).toHaveBeenCalledTimes(1)
  expect(ports.send).toHaveBeenCalledTimes(1)
  expect(instance.state.user).toBeNull()
  resolve(success(user))
  await restored(instance)
  expect(instance.state.user).toEqual(user)
  expect(ports.send).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(instance.state)).not.toContain(cookie)
})

it('restores a new plugin instance without exchanging another code', async () => {
  const first = app()
  const reply = await first.execute({
    id: 'login',
    command: 'login',
    payload: credentials,
  })
  expect(JSON.stringify(reply)).not.toContain(cookie)
  first.dispose()
  const second = app()
  await second.execute({ id: 'bootstrap', command: 'bootstrap', payload: {} })
  await restored(second)
  expect(second.state.user).toEqual(user)
  expect(
    ports.send.mock.calls.filter(([request]) =>
      request.url.endsWith('/auth/login'),
    ),
  ).toHaveLength(1)
  expect(ports.values.get(base)).toBe(cookie)
})

it('clears expired saved login and leaves the email login screen available', async () => {
  ports.values.set(base, cookie)
  ports.send.mockResolvedValueOnce({
    status: 401,
    body: { message: 'Fixture expired' },
  })
  const instance = app()
  await instance.execute({ id: 'bootstrap', command: 'bootstrap', payload: {} })
  await restored(instance)
  expect(instance.state.user).toBeNull()
  expect(instance.state.sessionNotice).toBeUndefined()
  expect(ports.values.has(base)).toBe(false)
  await instance.execute({
    id: 'login',
    command: 'login',
    payload: credentials,
  })
  expect(instance.state.user).toEqual(user)
})

it('offers restoration retry after a network failure and preserves the saved cookie', async () => {
  ports.values.set(base, cookie)
  ports.send.mockRejectedValueOnce(new ApiError('Fixture network failure', 0))
  const instance = app()
  await instance.execute({ id: 'bootstrap', command: 'bootstrap', payload: {} })
  await restored(instance)
  expect(instance.state.sessionNotice).toContain('暂时无法恢复登录')
  expect(ports.values.has(base)).toBe(true)
  await instance.execute({
    id: 'retry',
    command: 'restoreSession',
    payload: {},
  })
  await restored(instance)
  expect(instance.state.user).toEqual(user)
  expect(instance.state.sessionNotice).toBeUndefined()
})

it('does not restore a late result after panel close, but can restore when reopened', async () => {
  ports.values.set(base, cookie)
  let resolve!: (response: HttpResponse) => void
  ports.send.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const instance = app()
  await instance.execute({ id: 'bootstrap', command: 'bootstrap', payload: {} })
  instance.close()
  resolve(success(user))
  await restored(instance)
  expect(instance.state.user).toBeNull()
  expect(ports.values.has(base)).toBe(true)
  await instance.execute({ id: 'reopen', command: 'bootstrap', payload: {} })
  await restored(instance)
  expect(instance.state.user).toEqual(user)
})

it.each(['requestLoginCode', 'login'] as const)(
  'cancels an in-flight %s when the panel closes and discards its late reply',
  async (command) => {
    let finish!: (response: HttpResponse) => void
    ports.send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const instance = app()
    const request =
      command === 'requestLoginCode'
        ? { id: 'auth', command, payload: { email: credentials.email } }
        : { id: 'auth', command, payload: credentials }
    const pending = instance.execute(request)
    const rejected = expect(pending).rejects.toThrow('操作已取消')
    const [initialRequest] = ports.send.mock.calls[0]
    instance.close()
    expect(initialRequest.cancellation?.cancelled).toBe(true)
    finish(await respond(initialRequest))
    await rejected
    expect(instance.state.user).toBeNull()
    expect(ports.send).toHaveBeenCalledOnce()
    expect(ports.write).not.toHaveBeenCalled()
  },
)

it('forgets saved login on logout even offline, and never silently restores it again', async () => {
  const instance = app()
  await instance.execute({
    id: 'login',
    command: 'login',
    payload: credentials,
  })
  ports.send.mockRejectedValueOnce(new ApiError('Fixture offline', 0))
  await instance.execute({ id: 'logout', command: 'logout', payload: {} })
  expect(instance.state.user).toBeNull()
  expect(ports.values.has(base)).toBe(false)
  const fresh = app()
  await fresh.execute({ id: 'bootstrap', command: 'bootstrap', payload: {} })
  await restored(fresh)
  expect(fresh.state.user).toBeNull()
  expect(
    ports.send.mock.calls.filter(([request]) =>
      request.url.endsWith('/auth/login'),
    ),
  ).toHaveLength(1)
})

it('invalidates persistence when an established session receives unauthorized', async () => {
  const instance = app()
  await instance.execute({
    id: 'login',
    command: 'login',
    payload: credentials,
  })
  ports.send.mockResolvedValueOnce({
    status: 401,
    body: { message: 'Fixture expired' },
  })
  await expect(
    instance.execute({ id: 'refresh', command: 'refresh', payload: {} }),
  ).rejects.toThrow('Fixture expired')
  expect(instance.state.user).toBeNull()
  expect(ports.values.has(base)).toBe(false)
})

it('keeps a successful login usable and reports when Keychain saving is unavailable', async () => {
  ports.write.mockImplementation(() => {
    throw new Error('Fixture Keychain unavailable')
  })
  const instance = app()
  await instance.execute({
    id: 'login',
    command: 'login',
    payload: credentials,
  })
  expect(instance.state.user).toEqual(user)
  expect(instance.state.sessionNotice).toContain('未能保存登录状态')
  expect(ports.values.has(base)).toBe(false)
})

it.each([
  ['new-design', 'https://staging.example.test/sketch'],
  ['existing-design', 'https://staging.example.test/sketch'],
  ['new-design', 'https://app.example.test/sketch'],
  ['existing-design', 'https://app.example.test/sketch'],
])(
  'opens the successful task for %s on %s and clears the previous result when continuing',
  async (designId, webBaseUrl) => {
    vi.stubGlobal('__SKETCH_WEB_BASE_URL__', webBaseUrl)
    const instance = app()
    await instance.execute({
      id: 'login',
      command: 'login',
      payload: credentials,
    })
    instance.state.upload = {
      stage: 'succeeded',
      progress: 100,
      message: '设计稿上传成功',
      task: {
        id: 'completed-upload',
        projectId: 'returned-project',
        designId,
        versionId: 'version',
        status: 'succeeded',
        stage: '完成',
        progress: 100,
      },
    }
    await instance.execute({
      id: 'view',
      command: 'openUploadResult',
      payload: {},
    })
    expect(ports.openBrowser).toHaveBeenCalledWith(
      webBaseUrl + '/#/projects/returned-project/designs/' + designId,
    )
    expect(instance.state.upload.stage).toBe('succeeded')
    await instance.execute({
      id: 'continue',
      command: 'continueUpload',
      payload: {},
    })
    expect(instance.state.user).toEqual(user)
    expect(instance.state.upload).toEqual({
      stage: 'idle',
      progress: 0,
      message: '',
    })
    await instance.execute({
      id: 'bootstrap',
      command: 'bootstrap',
      payload: {},
    })
    expect(instance.state.upload.stage).toBe('idle')
    await expect(
      instance.execute({
        id: 'stale-view',
        command: 'openUploadResult',
        payload: {},
      }),
    ).rejects.toThrow('解析成功')
    expect(ports.openBrowser).toHaveBeenCalledOnce()
  },
)

it('does not open a result for a pending, failed or cancelled upload', async () => {
  const instance = app()
  await instance.execute({
    id: 'login',
    command: 'login',
    payload: credentials,
  })
  for (const stage of ['idle', 'parsing', 'failed', 'cancelled'] as const) {
    instance.state.upload = { stage, progress: 0, message: '' }
    await expect(
      instance.execute({
        id: 'view',
        command: 'openUploadResult',
        payload: {},
      }),
    ).rejects.toThrow('解析成功')
  }
  expect(ports.openBrowser).not.toHaveBeenCalled()
})

const createdProjectId = '00000000-0000-4000-8000-000000000010'
it('publishes a created project as editable without changing the selected document or existing designs', async () => {
  const instance = app()
  await instance.execute({
    id: 'login',
    command: 'login',
    payload: credentials,
  })
  instance.state.document = {
    documentId: 'selected-document',
    documentName: 'Document',
    pageId: 'selected-page',
    selectedIds: ['selected-board'],
    boards: [{ id: 'selected-board', name: 'Board', width: 100, height: 100 }],
  }
  instance.state.snapshot = {
    projects: [{ id: 'existing-project', name: 'Existing', archived: false }],
    members: [
      { projectId: 'existing-project', userId: user.id, role: 'editor' },
    ],
    designs: [
      { id: 'existing-design', projectId: 'existing-project', name: 'Design' },
    ],
  }
  const document = structuredClone(instance.state.document)
  const snapshot = structuredClone(instance.state.snapshot)
  ports.send.mockResolvedValueOnce(success({ id: createdProjectId }))
  const reply = await instance.execute({
    id: 'create',
    command: 'createProject',
    payload: { name: '  新项目  ' },
  })
  expect(reply).toEqual({
    projectId: createdProjectId,
    snapshot: instance.state.snapshot,
  })
  expect(editableProjects(instance.state.snapshot, user.id)).toContainEqual({
    id: createdProjectId,
    name: '新项目',
    archived: false,
  })
  expect(instance.state.snapshot.members).toContainEqual({
    projectId: createdProjectId,
    userId: user.id,
    role: 'owner',
  })
  expect(instance.state.snapshot.designs).toEqual(snapshot.designs)
  expect(instance.state.snapshot.projects[0]).toEqual(snapshot.projects[0])
  expect(instance.state.document).toEqual(document)
  expect(JSON.stringify(reply)).not.toContain(cookie)
  expect(ports.send).toHaveBeenCalledTimes(4)
})

it('requires login for project creation and preserves the list after a server failure', async () => {
  const instance = app()
  const request = {
    id: 'create',
    command: 'createProject' as const,
    payload: { name: 'Test' },
  }
  await expect(instance.execute(request)).rejects.toThrow('请先登录')
  expect(ports.send).not.toHaveBeenCalled()
  await instance.execute({
    id: 'login',
    command: 'login',
    payload: credentials,
  })
  const snapshot = structuredClone(instance.state.snapshot)
  ports.send.mockResolvedValueOnce({
    status: 403,
    body: { message: '没有创建权限' },
  })
  await expect(instance.execute(request)).rejects.toThrow('没有创建权限')
  expect(instance.state.snapshot).toEqual(snapshot)
  ports.send.mockResolvedValueOnce(success({ id: createdProjectId }))
  await expect(instance.execute(request)).resolves.toMatchObject({
    projectId: createdProjectId,
  })
})

it('blocks duplicate creation and session changes, and discards a late response after panel close', async () => {
  const instance = app()
  await instance.execute({
    id: 'login',
    command: 'login',
    payload: credentials,
  })
  let release!: (response: HttpResponse) => void
  ports.send.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve
      }),
  )
  const request = {
    id: 'create',
    command: 'createProject' as const,
    payload: { name: 'Test' },
  }
  const pending = instance.execute(request)
  const rejected = expect(pending).rejects.toThrow('操作已取消')
  await expect(instance.execute(request)).rejects.toThrow('请等待')
  await expect(
    instance.execute({ id: 'logout', command: 'logout', payload: {} }),
  ).rejects.toThrow('当前任务')
  await expect(
    instance.execute({ id: 'login', command: 'login', payload: credentials }),
  ).rejects.toThrow('请等待')
  const cancellation = ports.send.mock.calls.at(-1)![0].cancellation!
  instance.close()
  expect(cancellation.cancelled).toBe(true)
  release(success({ id: createdProjectId }))
  await rejected
  expect(instance.state.snapshot.projects).toEqual([])
  ports.send.mockResolvedValueOnce(success({ id: createdProjectId }))
  await expect(instance.execute(request)).resolves.toMatchObject({
    projectId: createdProjectId,
  })
})
