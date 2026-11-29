import { describe, expect, it, vi } from 'vitest'
import {
  SavedSession,
  type SessionStore,
} from '../src/host/application/saved-session'
import { ApiError } from '../src/host/api/sketch-client'
import { Cancellation } from '../src/core/upload/rules'

const baseUrl = 'https://staging.example.test/api'
const identity = {
  user: { id: 'fixture-user', name: 'Fixture', active: true },
  snapshot: { projects: [], members: [], designs: [] },
}
function fixture() {
  const values = new Map<string, string>()
  const store: SessionStore = {
    read: vi.fn((base) => values.get(base) || null),
    write: vi.fn((base, cookie) => {
      values.set(base, cookie)
    }),
    remove: vi.fn((base) => {
      values.delete(base)
    }),
  }
  const api = {
    baseUrl,
    loginWithCookie: vi.fn(
      async (_cookie: string, cancellation: Cancellation) => {
        cancellation.check()
        return identity
      },
    ),
    logout: vi.fn(async () => {}),
  }
  const saved = new SavedSession(api, store)
  return { values, store, api, saved }
}

describe('remembered Sketch sessions', () => {
  it('does not contact the service when no login has been saved', async () => {
    const { api, saved } = fixture()
    await expect(saved.restore(new Cancellation())).resolves.toBeNull()
    expect(api.loginWithCookie).not.toHaveBeenCalled()
  })
  it('saves only a validated cookie and restores it with a fresh API instance', async () => {
    const { values, store, api, saved } = fixture()
    await expect(
      saved.login('fixture-cookie', new Cancellation()),
    ).resolves.toEqual({ ...identity, remembered: true })
    expect(values.get(baseUrl)).toBe('fixture-cookie')
    expect([...values.values()]).toEqual(['fixture-cookie'])
    const freshApi = { ...api, loginWithCookie: vi.fn(async () => identity) }
    await expect(
      new SavedSession(freshApi, store).restore(new Cancellation()),
    ).resolves.toEqual(identity)
    expect(freshApi.loginWithCookie).toHaveBeenCalledWith(
      'fixture-cookie',
      expect.any(Cancellation),
    )
  })
  it.each([401, 403])(
    'forgets an expired or disabled session on business code %s',
    async (code) => {
      const { values, api, saved } = fixture()
      values.set(baseUrl, 'expired-fixture')
      api.loginWithCookie.mockRejectedValue(
        new ApiError('Fixture rejection', code),
      )
      await expect(saved.restore(new Cancellation())).resolves.toBeNull()
      expect(values.has(baseUrl)).toBe(false)
    },
  )
  it('preserves the saved cookie on transient network failures so restoration can be retried', async () => {
    const { values, api, saved } = fixture()
    values.set(baseUrl, 'fixture-cookie')
    api.loginWithCookie.mockRejectedValueOnce(
      new ApiError('Fixture network failure', 0),
    )
    await expect(saved.restore(new Cancellation())).rejects.toThrow(
      'Fixture network failure',
    )
    expect(values.get(baseUrl)).toBe('fixture-cookie')
    await expect(saved.restore(new Cancellation())).resolves.toEqual(identity)
  })
  it('keeps environments isolated during restore and logout', async () => {
    const { values, saved } = fixture()
    values.set(baseUrl, 'qa-fixture')
    values.set('https://api.example.test/api', 'production-fixture')
    await saved.logout()
    expect(values.has(baseUrl)).toBe(false)
    expect(values.get('https://api.example.test/api')).toBe(
      'production-fixture',
    )
  })
  it('removes local persistence even when server logout fails', async () => {
    const { values, api, saved } = fixture()
    values.set(baseUrl, 'fixture-cookie')
    api.logout.mockRejectedValue(new ApiError('Fixture network failure', 0))
    await expect(saved.logout()).resolves.toBeUndefined()
    expect(values.has(baseUrl)).toBe(false)
  })
  it('does not claim logout succeeded if the saved credential cannot be removed', async () => {
    const { store, api, saved } = fixture()
    vi.mocked(store.remove).mockImplementation(() => {
      throw new Error('Fixture Keychain locked')
    })
    await expect(saved.logout()).rejects.toThrow('Fixture Keychain locked')
    expect(api.logout).not.toHaveBeenCalled()
  })
  it('rejects a late restoration after cancellation without deleting the saved credential', async () => {
    const { values, api, saved } = fixture()
    values.set(baseUrl, 'fixture-cookie')
    let resolve!: (value: typeof identity) => void
    api.loginWithCookie.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done
        }),
    )
    const cancellation = new Cancellation()
    const pending = saved.restore(cancellation)
    cancellation.cancel()
    resolve(identity)
    await expect(pending).rejects.toThrow('操作已取消')
    expect(values.get(baseUrl)).toBe('fixture-cookie')
  })
  it('does not save a new identity if login is cancelled or rejected', async () => {
    const { values, api, saved, store } = fixture()
    values.set(baseUrl, 'old-fixture')
    api.loginWithCookie.mockRejectedValue(
      new ApiError('Fixture rejection', 401),
    )
    await expect(
      saved.login('new-fixture', new Cancellation()),
    ).rejects.toThrow('Fixture rejection')
    expect(values.has(baseUrl)).toBe(false)
    expect(store.write).not.toHaveBeenCalled()
    const cancelled = new Cancellation()
    cancelled.cancel()
    await expect(saved.login('new-fixture', cancelled)).rejects.toThrow(
      '操作已取消',
    )
    expect(store.write).not.toHaveBeenCalled()
  })
  it('reports an in-memory session when Keychain saving fails, without retaining the old identity', async () => {
    const { values, store, saved } = fixture()
    values.set(baseUrl, 'old-fixture')
    vi.mocked(store.write).mockImplementation(() => {
      throw new Error('Fixture Keychain unavailable')
    })
    await expect(
      saved.login('new-fixture', new Cancellation()),
    ).resolves.toEqual({ ...identity, remembered: false })
    expect(values.has(baseUrl)).toBe(false)
  })
})
