export function openBrowser(url: string): void {
  const nativeUrl = NSURL.URLWithString(url)
  if (!nativeUrl || !NSWorkspace.sharedWorkspace().openURL(nativeUrl))
    throw new Error('无法打开浏览器，请检查系统默认浏览器设置后重试')
}
