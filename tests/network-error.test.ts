import { expect, it, vi } from 'vitest'
import { nativeNetworkError } from '../src/host/native/network-error'

it.each([
  [-1022, 'macOS 安全策略阻止'],
  [-1200, 'HTTPS 证书和 TLS'],
  [-1202, 'HTTPS 证书和 TLS'],
  [-1001, '请求超时'],
  [-1003, 'DNS'],
  [-1004, '无法连接服务'],
  [-1009, '当前网络不可用'],
])(
  'classifies URL loading error %s without losing the native code',
  (code, text) => {
    const result = nativeNetworkError({
      domain: () => 'NSURLErrorDomain',
      code: () => code,
    })
    expect(result.code).toBe(0)
    expect(result.message).toContain(text)
    expect(result.message).toContain(String(code))
  },
)

it('does not expose NSError descriptions, URLs, request headers or userInfo', () => {
  const error = {
    domain: () => 'NSURLErrorDomain',
    code: () => -1022,
    localizedDescription: vi.fn(() => 'sensitive-description'),
    userInfo: vi.fn(() => ({
      Authorization: 'sensitive-header',
      password: 'sensitive-password',
    })),
  }
  expect(nativeNetworkError(error).message).not.toContain('sensitive')
  expect(error.localizedDescription).not.toHaveBeenCalled()
  expect(error.userInfo).not.toHaveBeenCalled()
})

it('does not misclassify other native domains or missing responses as ATS failures', () => {
  expect(
    nativeNetworkError({ domain: () => 'OtherDomain', code: () => -1022 })
      .message,
  ).not.toContain('HTTP')
  expect(nativeNetworkError(null).message).not.toContain('超时')
  expect(
    nativeNetworkError({ domain: () => 'NSURLErrorDomain', code: () => NaN })
      .message,
  ).not.toContain('NaN')
})
