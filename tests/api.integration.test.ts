import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AddressInfo } from 'node:net'
import {
  SketchApiClient,
  type HttpRequest,
  type HttpTransport,
} from '../src/host/api/sketch-client'
import { Cancellation } from '../src/core/upload/rules'
import {
  createMockServer,
  designId,
  fixtureCookie,
  fixtureCredentials,
  projectId,
  uploadId,
} from '../scripts/mock-server.mjs'

class FetchTransport implements HttpTransport {
  async send(request: HttpRequest) {
    const controller = new AbortController()
    const unsubscribe = request.cancellation?.subscribe(() =>
      controller.abort(),
    )
    const headers = { ...request.headers }
    let body: string | FormData | undefined
    if (request.multipart) {
      body = new FormData()
      body.append(
        'file',
        new Blob([request.multipart.path]),
        request.multipart.name,
      )
    } else if (request.json !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(request.json)
    }
    try {
      const response = await fetch(request.url, {
        body,
        headers,
        method: request.method,
        redirect: 'manual',
        signal: controller.signal,
      })
      const sessionCookie = request.captureSession
        ? response.headers
            .getSetCookie()
            .find((cookie) => cookie.startsWith('sketch_session='))
            ?.split(';')[0]
        : undefined
      return {
        status: response.status,
        body: await response.json(),
        sessionCookie,
      }
    } finally {
      unsubscribe?.()
    }
  }
}

let mock: ReturnType<typeof createMockServer>
let base: string
let transport: FetchTransport
const input = {
  projectId,
  name: 'Wire fixture',
  note: '',
  documentId: 'doc',
  pageId: 'page',
  boardIds: ['board'],
}
beforeEach(async () => {
  mock = createMockServer(async (file) => file.toString() === 'test bytes')
  await new Promise<void>((resolve, reject) => {
    mock.server.once('error', reject)
    mock.server.listen(0, '127.0.0.1', resolve)
  })
  base =
    'http://127.0.0.1:' + (mock.server.address() as AddressInfo).port + '/api'
  transport = new FetchTransport()
})
afterEach(async () => {
  mock.server.closeAllConnections()
  await new Promise<void>((resolve) => mock.server.close(() => resolve()))
})

async function signIn(api: SketchApiClient) {
  const cancellation = new Cancellation()
  const { email, code } = fixtureCredentials
  const cookie = await api.exchangeLoginCode(email, code, cancellation)
  return api.loginWithCookie(cookie, cancellation)
}

it('requests a code, verifies an HTTP-only cookie, restores it with a fresh client and revokes it on logout', async () => {
  const api = new SketchApiClient(base, transport)
  const cancellation = new Cancellation()
  await api.requestLoginCode(fixtureCredentials.email, cancellation)
  const identity = await signIn(api)
  expect(identity.user).toMatchObject({ id: '1', active: true })
  expect(identity.snapshot.projects).toContainEqual(
    expect.objectContaining({ id: projectId }),
  )
  expect(JSON.stringify(identity)).not.toContain(fixtureCookie)
  const invalidated = vi.fn()
  const restored = new SketchApiClient(base, new FetchTransport(), invalidated)
  await expect(
    restored.loginWithCookie(fixtureCookie, cancellation),
  ).resolves.toEqual(identity)
  await api.logout()
  expect(api.authenticated).toBe(false)
  await expect(restored.snapshot()).rejects.toMatchObject({ code: 401 })
  expect(restored.authenticated).toBe(false)
  expect(invalidated).toHaveBeenCalledOnce()
  expect(mock.requests.map(({ path }) => path)).toEqual([
    '/auth/code',
    '/auth/login',
    '/sketch/me',
    '/sketch/snapshot',
    '/sketch/me',
    '/sketch/snapshot',
    '/auth/logout',
    '/sketch/snapshot',
  ])
})

it('surfaces invalid codes and rate limits without treating them as expired sessions', async () => {
  const invalidated = vi.fn()
  const api = new SketchApiClient(base, transport, invalidated)
  await expect(
    api.exchangeLoginCode(
      fixtureCredentials.email,
      '999999',
      new Cancellation(),
    ),
  ).rejects.toMatchObject({ code: 401, message: '验证码无效或已过期' })
  await expect(
    api.requestLoginCode('limited@example.test', new Cancellation()),
  ).rejects.toMatchObject({ code: 429, message: '请稍后再获取验证码' })
  expect(invalidated).not.toHaveBeenCalled()
  expect(api.authenticated).toBe(false)
})

it('rejects missing, malformed, and insecure production cookies before using them', async () => {
  const response = { status: 200, body: { authenticated: true } }
  const send = vi.fn().mockResolvedValue(response)
  const api = new SketchApiClient(base, { send })
  await expect(
    api.exchangeLoginCode(
      fixtureCredentials.email,
      fixtureCredentials.code,
      new Cancellation(),
    ),
  ).rejects.toMatchObject({ code: 502 })
  for (const cookie of [
    'unknown=value',
    '__Host-' + fixtureCookie,
    fixtureCookie + '; other=1',
  ])
    await expect(
      api.loginWithCookie(cookie, new Cancellation()),
    ).rejects.toMatchObject({ code: 401 })
  expect(api.authenticated).toBe(false)
  expect(send).toHaveBeenCalledOnce()
})

it('discards a late identity after cancellation without requesting the snapshot', async () => {
  let resolve!: (value: { status: number; body: unknown }) => void
  const send = vi.fn(
    () =>
      new Promise<{ status: number; body: unknown }>((done) => {
        resolve = done
      }),
  )
  const api = new SketchApiClient(base, { send })
  const cancellation = new Cancellation()
  const pending = api.loginWithCookie(fixtureCookie, cancellation)
  cancellation.cancel()
  resolve({ status: 200, body: { id: '1', name: 'Fixture', active: true } })
  await expect(pending).rejects.toThrow('操作已取消')
  expect(api.authenticated).toBe(false)
  expect(send).toHaveBeenCalledOnce()
})

it('accepts raw project creation results and preserves an active session on permission failure', async () => {
  const invalidated = vi.fn()
  const api = new SketchApiClient(base, transport, invalidated)
  await signIn(api)
  await expect(
    api.createProject({ name: ' Project ' }, new Cancellation()),
  ).resolves.toEqual({ id: projectId })
  await expect(
    api.createProject({ name: 'Forbidden' }, new Cancellation()),
  ).rejects.toMatchObject({ code: 403 })
  expect(api.authenticated).toBe(true)
  expect(invalidated).not.toHaveBeenCalled()
})

it.each([undefined, designId])(
  'uploads raw multipart data and tracks the returned task for design %s',
  async (existing) => {
    const api = new SketchApiClient(base, transport)
    await signIn(api)
    const cancellation = new Cancellation()
    await expect(
      api.initialize({ ...input, designId: existing }, 10, cancellation),
    ).resolves.toEqual({ uploadId, chunkCount: 1, chunkSize: 4096 })
    await expect(
      api.part(projectId, uploadId, 0, 'test bytes', cancellation),
    ).resolves.toEqual({ index: 0, size: 10 })
    await expect(
      api.complete(projectId, uploadId, cancellation),
    ).resolves.toMatchObject({ id: uploadId, status: 'queued' })
    await expect(api.task(uploadId, cancellation)).resolves.toMatchObject({
      id: uploadId,
      status: 'succeeded',
      designId,
    })
  },
)

it('cancels a partial upload through the project upload route', async () => {
  const api = new SketchApiClient(base, transport)
  await signIn(api)
  const cancellation = new Cancellation()
  await api.initialize(input, 10, cancellation)
  await api.part(projectId, uploadId, 0, 'test bytes', cancellation)
  await api.cancel(projectId, uploadId)
  expect(mock.parts.size).toBe(0)
})
