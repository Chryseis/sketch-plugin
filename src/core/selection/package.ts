type JsonObject = Record<string, unknown>
function object(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonObject)
    : {}
}
function visit(value: unknown, fn: (key: string, value: unknown) => void) {
  if (Array.isArray(value)) {
    value.forEach((v) => visit(v, fn))
    return
  }
  for (const [key, child] of Object.entries(object(value))) {
    fn(key, child)
    if (child && typeof child === 'object') visit(child, fn)
  }
}

export function restoreTextBoardIds(
  pages: JsonObject[],
  meta: JsonObject,
  textBoards: ReadonlyMap<string, string>,
) {
  const pageIndex = object(meta.pagesAndArtboards)
  let restored = 0
  for (const page of pages) {
    if (!Array.isArray(page.layers)) continue
    for (const layer of page.layers) {
      const frame = object(layer)
      const generatedId = String(frame.do_objectID)
      const textId = textBoards.get(generatedId)
      if (!textId) continue
      const children = frame.layers
      const text = object(Array.isArray(children) ? children[0] : undefined)
      if (
        frame._class !== 'group' ||
        frame.groupBehavior !== 1 ||
        !Array.isArray(children) ||
        children.length !== 1 ||
        text._class !== 'text' ||
        text.do_objectID !== textId
      )
        throw new Error('临时副本中文字画板结构无效')

      // The merge worker matches page roots by ID. The editable text still
      // needs its own distinct Sketch object ID inside the new root.
      frame.do_objectID = textId
      text.do_objectID = generatedId
      const pageId = String(page.do_objectID)
      const entry = object(pageIndex[pageId])
      const artboards = object(entry.artboards)
      artboards[textId] = artboards[generatedId] ?? { name: frame.name }
      delete artboards[generatedId]
      pageIndex[pageId] = { name: page.name, ...entry, artboards }
      restored++
    }
  }
  if (restored !== textBoards.size) throw new Error('临时副本中找不到文字画板')
  meta.pagesAndArtboards = pageIndex
}

export function prunePackage(document: JsonObject, pages: JsonObject[]) {
  const usedStyles = new Set<string>(),
    imageReferences = new Set<string>()
  visit(pages, (key, value) => {
    if (key === '_class' && value === 'symbolInstance')
      throw new Error('组件展开不完整，已停止上传以避免图层缺失')
    if (
      typeof value === 'string' &&
      ['sharedStyleID', 'sharedObjectID'].includes(key)
    )
      usedStyles.add(value)
  })
  for (const key of ['layerStyles', 'layerTextStyles']) {
    const collection = object(document[key])
    if (Array.isArray(collection.objects))
      collection.objects = collection.objects.filter((style) =>
        usedStyles.has(String(object(style).do_objectID)),
      )
  }
  for (const key of ['foreignLayerStyles', 'foreignTextStyles']) {
    if (Array.isArray(document[key]))
      document[key] = document[key].filter((style) =>
        usedStyles.has(String(object(style).localSharedStyleID)),
      )
  }
  // Selected instances have been detached while their masters were available.
  document.foreignSymbols = []
  visit([document, ...pages], (key, value) => {
    if (
      key === '_ref' &&
      typeof value === 'string' &&
      value.startsWith('images/')
    )
      imageReferences.add(value)
  })
  return { document, pages, imageReferences }
}
