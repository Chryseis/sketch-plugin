import type { SessionStore } from '../application/saved-session'
import { normalizeBaseUrl, validSessionCookie } from '../api/sketch-client'

const service = 'cn.chryseis.sketch-plugin.session'
const notFound = -25300
const maxCookieBytes = 128

function loadSecurity() {
  if (
    typeof SecKeychainFindGenericPassword === 'undefined' &&
    !Mocha.sharedRuntime().loadFrameworkWithName_inDirectory(
      'Security',
      '/System/Library/Frameworks',
    )
  )
    throw new Error('无法访问 macOS 钥匙串')
}

export class KeychainSessionStore implements SessionStore {
  constructor(private readonly serviceName = service) {}

  private query(baseUrl: string) {
    loadSecurity()
    const query = NSMutableDictionary.dictionary()
    query.setObject_forKey(kSecClassGenericPassword, kSecClass)
    query.setObject_forKey(this.serviceName, kSecAttrService)
    query.setObject_forKey(normalizeBaseUrl(baseUrl), kSecAttrAccount)
    return query
  }

  read(baseUrl: string): string | null {
    loadSecurity()
    const account = normalizeBaseUrl(baseUrl)
    const length = MOPointer.alloc().init()
    const buffer = MOPointer.alloc().init()
    // CocoaScript treats SecItemCopyMatching's CFTypeRef result as an opaque
    // object. The byte-buffer API has explicit pointer metadata, so Foundation
    // can copy the bytes before Security frees the allocated buffer.
    const status = Number(
      SecKeychainFindGenericPassword(
        null,
        NSString.stringWithString(this.serviceName).lengthOfBytesUsingEncoding(
          NSUTF8StringEncoding,
        ),
        this.serviceName,
        NSString.stringWithString(account).lengthOfBytesUsingEncoding(
          NSUTF8StringEncoding,
        ),
        account,
        length,
        buffer,
        null,
      ),
    )
    if (status === notFound) return null
    if (status !== 0)
      throw new Error('无法读取钥匙串登录状态（' + status + '）')
    try {
      const size = Number(length.value())
      if (!size || size > maxCookieBytes) {
        this.remove(baseUrl)
        return null
      }
      const text = NSString.alloc().initWithData_encoding(
        NSData.dataWithBytes_length(buffer.value(), size),
        NSUTF8StringEncoding,
      )
      const cookie = text ? String(text) : undefined
      if (!validSessionCookie(cookie, account)) {
        this.remove(baseUrl)
        return null
      }
      return cookie
    } finally {
      SecKeychainItemFreeContent(null, buffer.value())
    }
  }

  write(baseUrl: string, cookie: string) {
    if (!validSessionCookie(cookie, normalizeBaseUrl(baseUrl)))
      throw new Error('无法保存无效的登录状态')
    const query = this.query(baseUrl)
    const attributes = NSMutableDictionary.dictionary()
    attributes.setObject_forKey(
      NSString.stringWithString(cookie).dataUsingEncoding(NSUTF8StringEncoding),
      kSecValueData,
    )
    let status = Number(SecItemUpdate(query, attributes))
    if (status === notFound) {
      query.addEntriesFromDictionary(attributes)
      query.setObject_forKey('Sketch 上传插件登录状态', kSecAttrLabel)
      status = Number(SecItemAdd(query, null))
    }
    if (status !== 0)
      throw new Error('无法保存钥匙串登录状态（' + status + '）')
  }

  remove(baseUrl: string) {
    const query = this.query(baseUrl)
    const status = Number(SecItemDelete(query))
    if (status !== 0 && status !== notFound)
      throw new Error('无法清除钥匙串登录状态（' + status + '）')
  }
}
