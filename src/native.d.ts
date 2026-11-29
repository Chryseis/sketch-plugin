declare const NSFileManager: any,
  NSTemporaryDirectory: any,
  NSUUID: any,
  NSURL: any,
  NSData: any,
  NSString: any,
  NSUTF8StringEncoding: any,
  NSJSONSerialization: any,
  NSFileHandle: any,
  NSTask: any,
  NSDocumentController: any,
  MOPointer: any,
  NSChangeCleared: any,
  NSMutableURLRequest: any,
  NSURLSession: any,
  NSURLSessionConfiguration: any,
  NSOperationQueue: any,
  NSHTTPCookie: any,
  COScript: any,
  NSMakeRect: any
declare module 'sketch/dom' {
  const sketch: any
  export = sketch
}
declare const __SKETCH_API_BASE_URL__: string
declare const __SKETCH_WEB_BASE_URL__: string
declare module 'sketch/async' {
  export function createFiber(): {
    cleanup(): void
    onCleanup(fn: () => void): void
  }
}
declare module 'sketch-module-web-view' {
  const BrowserWindow: any
  export default BrowserWindow
}
declare module '@skpm/timers' {
  export const setTimeout: (fn: () => void, ms: number) => number
  export const clearTimeout: (id: number) => void
  export const setInterval: (fn: () => void, ms: number) => number
  export const clearInterval: (id: number) => void
}
declare module 'sketch/ui' {
  const UI: any
  export = UI
}

declare const NSThread: any, WKWebView: any
declare const NSWorkspace: any
declare module 'sketch-module-web-view/remote' {
  export function sendToWebview(id: string, script: string): void
  export function isWebviewPresent(id: string): boolean
}

declare const NSMutableData: any
declare const Mocha: any,
  NSMutableDictionary: any,
  SecKeychainFindGenericPassword: any,
  SecKeychainItemFreeContent: any,
  SecItemAdd: any,
  SecItemUpdate: any,
  SecItemDelete: any,
  kSecClassGenericPassword: any,
  kSecClass: any,
  kSecAttrService: any,
  kSecAttrAccount: any,
  kSecAttrLabel: any,
  kSecValueData: any
declare const WKWebViewConfiguration: any,
  WKWebsiteDataStore: any,
  NSViewWidthSizable: number,
  NSViewHeightSizable: number
declare module 'mocha-js-delegate' {
  const Delegate: any
  export default Delegate
}
