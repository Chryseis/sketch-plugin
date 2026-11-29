import { it, expect, vi } from 'vitest'
import { BridgeDispatcher } from '../src/host/application/bridge-dispatcher'
import { requestSchema } from '../src/contracts/bridge'
it('validates project creation fields and prevents the UI from choosing an owner or credentials', async () => {
  const execute = vi.fn(async (request) => request.payload)
  const send = vi.fn()
  const dispatcher = new BridgeDispatcher(execute, send)
  await dispatcher.dispatch({
    id: 'project',
    command: 'createProject',
    payload: { name: '  新项目  ', description: '  简介  ' },
  })
  expect(execute).toHaveBeenCalledWith({
    id: 'project',
    command: 'createProject',
    payload: { name: '新项目', description: '简介' },
  })
  execute.mockClear()
  for (const payload of [
    { name: '   ' },
    { name: 'x'.repeat(81) },
    { name: 'Project', description: 'x'.repeat(501) },
    { name: 'Project', ownerId: 'other-user' },
    { name: 'Project', token: 'untrusted' },
    { name: 'Project', url: 'https://attacker.test' },
  ]) {
    await dispatcher.dispatch({
      id: 'invalid',
      command: 'createProject',
      payload,
    })
  }
  expect(execute).not.toHaveBeenCalled()
})
it('rejects the removed password login command before reaching the host', async () => {
  const execute = vi.fn(),
    send = vi.fn()
  const dispatcher = new BridgeDispatcher(execute, send)
  await dispatcher.dispatch({
    id: 'legacy',
    command: 'login',
    payload: { username: 'fixture-user', password: 'fixture-password' },
  })
  expect(execute).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({
      id: 'legacy',
      ok: false,
      error: expect.objectContaining({ code: 'INVALID_REQUEST' }),
    }),
  )
})
it('validates email login bridge input and keeps session cookies host-owned', () => {
  const payload = { email: ' MEMBER@EXAMPLE.TEST ', code: '012345' }
  expect(
    requestSchema.parse({ id: 'login', command: 'login', payload }).payload,
  ).toEqual({ email: 'member@example.test', code: '012345' })
  expect(
    requestSchema.parse({
      id: 'code',
      command: 'requestLoginCode',
      payload: { email: payload.email },
    }).payload,
  ).toEqual({ email: 'member@example.test' })
  for (const invalid of [
    { ...payload, code: '12345' },
    { ...payload, code: 123456 },
    { ...payload, email: 'name' },
    { ...payload, cookie: 'untrusted' },
    { ...payload, url: 'https://other.test' },
  ])
    expect(
      requestSchema.safeParse({
        id: 'login',
        command: 'login',
        payload: invalid,
      }).success,
    ).toBe(false)
})
it('allows requesting restoration but never accepts a token or storage selector from the UI', () => {
  expect(
    requestSchema.safeParse({
      id: 'restore',
      command: 'restoreSession',
      payload: {},
    }).success,
  ).toBe(true)
  for (const payload of [
    { token: 'fixture' },
    { baseUrl: 'https://other.test' },
    { service: 'other-keychain-item' },
  ])
    expect(
      requestSchema.safeParse({
        id: 'restore',
        command: 'restoreSession',
        payload,
      }).success,
    ).toBe(false)
})
it('does not dispatch arbitrary commands and correlates valid responses', async () => {
  const execute = vi.fn(async () => ({ safe: true })),
    send = vi.fn()
  const dispatcher = new BridgeDispatcher(execute, send)
  await dispatcher.dispatch('{bad')
  await dispatcher.dispatch({ id: 'a', command: 'shell', payload: {} })
  expect(execute).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'a', ok: false }),
  )
  await dispatcher.dispatch({ id: 'b', command: 'bootstrap', payload: {} })
  expect(send).toHaveBeenCalledWith({
    kind: 'response',
    id: 'b',
    ok: true,
    result: { safe: true },
  })
})
it.each(['continueUpload', 'openUploadResult'])(
  'accepts %s without accepting an arbitrary URL or task identity',
  (command) => {
    expect(
      requestSchema.safeParse({ id: 'result', command, payload: {} }).success,
    ).toBe(true)
    for (const payload of [
      { url: 'https://attacker.test' },
      { projectId: 'other', designId: 'other' },
    ])
      expect(
        requestSchema.safeParse({ id: 'result', command, payload }).success,
      ).toBe(false)
  },
)
