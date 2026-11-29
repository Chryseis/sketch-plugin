export function loadPluginPage(webview: any, plugin: any) {
  const url = plugin.urlForResourceNamed('ui/index.html')
  if (!url) throw new Error('插件资源缺失，请重新构建或安装')
  // BrowserWindow.loadURL re-encodes percent escapes in file URL strings.
  // Keep the NSURL intact, including spaces and Unicode in installed paths.
  webview.loadFileURL_allowingReadAccessToURL(
    url,
    url.URLByDeletingLastPathComponent(),
  )
}
