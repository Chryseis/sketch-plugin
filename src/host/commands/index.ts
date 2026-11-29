import BrowserWindow from 'sketch-module-web-view'
import { sendToWebview, isWebviewPresent } from 'sketch-module-web-view/remote'
import { PluginApplication } from '../application/plugin-application'
import { BridgeDispatcher } from '../application/bridge-dispatcher'
import type { BridgeMessage } from '../../contracts/bridge'
import { loadPluginPage } from '../native/plugin-page'
const identifier = 'cn.chryseis.sketch-plugin.window'
export function onRun(context: any) {
  const dictionary = NSThread.mainThread().threadDictionary()
  if (isWebviewPresent(identifier)) {
    dictionary[identifier].makeKeyAndOrderFront(null)
    sendToWebview(
      identifier,
      'window.dispatchEvent(new Event("sketch-selection-changed"))',
    )
    return
  }
  const application = new PluginApplication()
  const window = new BrowserWindow({
    identifier,
    title: 'Sketch 设计稿上传',
    width: 420,
    height: 788,
    minWidth: 380,
    minHeight: 650,
    resizable: true,
    maximizable: false,
    show: false,
    alwaysOnTop: true,
    hidesOnDeactivate: false,
    acceptsFirstMouse: true,
    webPreferences: { devTools: true },
  })
  const nativeWebView = window.getNativeWebViewHandle()
  const send = (message: BridgeMessage) => {
    const serialized = JSON.stringify(message)
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029')
    nativeWebView.evaluateJavaScript_completionHandler(
      'window.__sketchReceive && window.__sketchReceive(' + serialized + ')',
      null,
    )
  }
  const dispatcher = new BridgeDispatcher(
    (request) => application.execute(request),
    send,
  )
  window.webContents.on('sketchBridge', (value: unknown) => {
    void dispatcher.dispatch(value)
  })
  const unsubscribe = application.subscribe((state) =>
    send({ kind: 'state', state }),
  )
  window.on('ready-to-show', () => window.show())
  window.on('close', (event: any) => {
    event.preventDefault()
    application.close()
    window.hide()
  })
  window.on('closed', () => {
    unsubscribe()
    application.dispose()
  })
  // Selection/document events refresh the panel. Avoid background native queries:
  // some Sketch versions can stall while traversing detached nested groups.
  try {
    loadPluginPage(nativeWebView, context.plugin)
  } catch (error) {
    window.destroy()
    throw error
  }
}
export function onSelectionChanged() {
  if (isWebviewPresent(identifier))
    sendToWebview(
      identifier,
      'window.dispatchEvent(new Event("sketch-selection-changed"))',
    )
}
