import { ApiError } from '../api/sketch-client'

interface NativeError {
  domain(): unknown
  code(): unknown
}

// NSError descriptions and userInfo can contain request URLs or credentials.
// Only use the known domain and numeric code to construct a safe message.
export function nativeNetworkError(error?: NativeError | null): ApiError {
  const code =
    error && String(error.domain()) === 'NSURLErrorDomain'
      ? Number(error.code())
      : undefined
  let message = '网络连接失败，请检查网络或服务地址'
  if (code === -1022)
    message =
      '当前服务使用 HTTP，已被 macOS 安全策略阻止，请切换到 HTTPS 服务环境'
  else if (code !== undefined && code >= -1206 && code <= -1200)
    message = '无法建立安全连接，请检查服务端 HTTPS 证书和 TLS 配置'
  else if (code === -1001) message = '请求超时，请检查网络或稍后重试'
  else if (code === -1003) message = '无法解析服务地址，请检查网络或 DNS 配置'
  else if (code === -1004) message = '无法连接服务，请检查网络或服务是否可用'
  else if (code === -1009) message = '当前网络不可用，请检查网络连接'
  return new ApiError(
    message + (Number.isSafeInteger(code) ? '（网络错误 ' + code + '）' : ''),
    0,
  )
}
