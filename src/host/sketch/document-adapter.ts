import sketch from 'sketch/dom'
import type { BoardSnapshot, UploadInput } from '../../contracts/model'
import {
  assertSelection,
  normalizeBoardSelection,
} from '../../core/selection/rules'
import { prunePackage, restoreTextBoardIds } from '../../core/selection/package'
import { Cancellation } from '../../core/upload/rules'
import type {
  DocumentPort,
  PreparedDocument,
} from '../application/upload-coordinator'
import {
  copyFile,
  readText,
  remove,
  runTool,
  sizeOf,
  temporaryDirectory,
  writeText,
} from '../native/files'
import { wait } from '../native/timing'
function array(native: any): any[] {
  if (Array.isArray(native)) return native
  const result = []
  for (let index = 0; index < Number(native?.count() || 0); index++)
    result.push(native.objectAtIndex(index))
  return result
}
function save(document: any, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    document.save(
      path,
      { saveMode: sketch.Document.SaveMode.SaveTo },
      (error: any) =>
        error ? reject(new Error(String(error.message || error))) : resolve(),
    )
  })
}
function topBoards(page: any): any[] {
  // canvasLevelFrames/find('Artboard') traverses nested groups through a native
  // NSArray.includes path that can stall Sketch 2026.1. Read page children only.
  return page.layers.filter(
    (layer: any) =>
      layer.type !== 'SymbolMaster' &&
      (layer.type === 'Artboard' ||
        layer.type === 'Frame' ||
        layer.type === 'Graphic' ||
        layer.type === 'Text' ||
        (layer.type === 'Group' && (layer.isFrame || layer.isGraphicFrame))),
  )
}

function wrapTextBoard(layer: any, page: any): string {
  const { x, y, width, height } = layer.frame
  const corners = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ].map(([left, top]) =>
    new sketch.Rectangle(left, top, 0, 0).changeBasis({ from: layer }),
  )
  const xs = corners.map((corner) => corner.x)
  const ys = corners.map((corner) => corner.y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  const index = layer.index
  const frame = new sketch.Group.Frame({
    name: layer.name,
    parent: page,
    frame: {
      x: left,
      y: top,
      width: Math.max(1, Math.max(...xs) - left),
      height: Math.max(1, Math.max(...ys) - top),
    },
  })
  frame.background.enabled = false
  frame.clipsContents = false
  layer.parent = frame
  layer.frame = { x: x - left, y: y - top, width, height }
  frame.index = index
  return String(frame.id)
}

function detach(layer: any) {
  if (layer.type === 'SymbolInstance') {
    layer.detach({ recursively: true })
    return
  }
  for (const child of [...(layer.layers || [])]) detach(child)
}
function directory(path: string) {
  NSFileManager.defaultManager().createDirectoryAtPath_withIntermediateDirectories_attributes_error(
    path,
    true,
    null,
    null,
  )
}
export class SketchDocumentAdapter implements DocumentPort {
  private cached?: BoardSnapshot
  private cacheStamp = ''
  private preparing = false
  constructor(
    private readonly getDocument: () => any = () =>
      sketch.getSelectedDocument(),
  ) {}
  get suppressSelection() {
    return this.preparing
  }
  current(thumbnails = false): BoardSnapshot | null {
    const document = this.getDocument()
    if (!document?.selectedPage) return null
    const page = document.selectedPage,
      layers = topBoards(page),
      ancestors: Record<string, string> = {}
    const selectedLayers = document.selectedLayers.layers
    for (const selected of selectedLayers) {
      let layer = selected
      const visited = new Set<string>()
      while (layer && layer.type !== 'Page' && !visited.has(String(layer.id))) {
        visited.add(String(layer.id))
        const parent = layer.parent
        if (parent) ancestors[String(layer.id)] = String(parent.id)
        layer = parent
      }
    }
    const selectedIds = normalizeBoardSelection(
      selectedLayers.map((l: any) => String(l.id)),
      ancestors,
      layers.map((l) => String(l.id)),
    )
    const stamp = [
      document.id,
      page.id,
      ...layers.map(
        (l) =>
          String(l.id) +
          ':' +
          l.name +
          ':' +
          l.frame.width +
          ':' +
          l.frame.height,
      ),
    ].join('|')
    const old = this.cacheStamp === stamp ? this.cached : undefined
    const boards = layers.map((layer) => {
      let thumbnail = old?.boards.find(
        (b) => b.id === String(layer.id),
      )?.thumbnail
      if (thumbnails && !thumbnail) {
        try {
          const scale = Math.min(
            1,
            200 / Math.max(layer.frame.width, layer.frame.height, 1),
          )
          const data = sketch.export(layer, {
            output: false,
            formats: 'png',
            scales: String(scale),
          })
          thumbnail = 'data:image/png;base64,' + data.toString('base64')
        } catch {
          thumbnail = undefined
        }
      }
      return {
        id: String(layer.id),
        name: String(layer.name),
        width: Number(layer.frame.width),
        height: Number(layer.frame.height),
        thumbnail,
      }
    })
    this.cacheStamp = stamp
    this.cached = {
      documentId: String(document.id),
      documentName: String(document.sketchObject.displayName()).replace(
        /\.sketch$/i,
        '',
      ),
      pageId: String(page.id),
      boards,
      selectedIds,
    }
    return this.cached
  }
  async loadThumbnails(
    snapshot: BoardSnapshot,
    valid: () => boolean,
    publish: (snapshot: BoardSnapshot) => void,
  ) {
    const document = this.getDocument()
    for (let index = 0; index < snapshot.boards.length; index++) {
      if (
        !valid() ||
        this.preparing ||
        String(this.getDocument()?.id) !== snapshot.documentId
      )
        return
      const board = snapshot.boards[index]
      if (!board.thumbnail) {
        const layer = document.getLayerWithID(board.id)
        if (layer) {
          try {
            const scale = Math.min(
              1,
              200 / Math.max(board.width, board.height, 1),
            )
            board.thumbnail =
              'data:image/png;base64,' +
              sketch
                .export(layer, {
                  output: false,
                  formats: 'png',
                  scales: String(scale),
                })
                .toString('base64')
            const cached = this.cached?.boards.find(
              (item) => item.id === board.id,
            )
            if (cached) cached.thumbnail = board.thumbnail
          } catch {
            /* show a placeholder if Sketch cannot render this layer */
          }
        }
      }
      if (index % 4 === 3 || index === snapshot.boards.length - 1) {
        if (valid()) publish({ ...snapshot, boards: [...snapshot.boards] })
        await wait(1, new Cancellation())
      }
    }
  }
  invalidate() {
    this.cached = undefined
    this.cacheStamp = ''
  }
  select(documentId: string, pageId: string, ids: string[]) {
    const current = this.current()
    if (
      !current ||
      current.documentId !== documentId ||
      current.pageId !== pageId
    )
      throw new Error('文档或页面已切换，请刷新')
    const document = this.getDocument(),
      available = new Set(current.boards.map((b) => b.id))
    if (ids.some((id) => !available.has(id))) throw new Error('画板已不存在')
    document.selectedLayers.clear()
    for (const id of ids) document.getLayerWithID(id).selected = true
    return this.current(false)
  }
  async prepare(
    input: UploadInput,
    cancellation: Cancellation,
  ): Promise<PreparedDocument> {
    const current = this.current()
    assertSelection(current, input.documentId, input.pageId, input.boardIds)
    const source = this.getDocument(),
      root = temporaryDirectory()
    let copy: any
    this.preparing = true
    try {
      const snapshot = root + '/snapshot.sketch',
        selected = root + '/selected.sketch',
        output = root + '/upload.sketch'
      await save(source, snapshot)
      cancellation.check()
      const error = MOPointer.alloc().init()
      const native =
        NSDocumentController.sharedDocumentController().openDocumentWithContentsOfURL_display_error(
          NSURL.fileURLWithPath(snapshot),
          false,
          error,
        )
      if (!native || error.value()) throw new Error('无法打开临时文档副本')
      copy = sketch.Document.fromNative(native)
      const selectedIds = new Set(input.boardIds),
        page = copy.getLayerWithID(input.pageId)
      if (!page) throw new Error('临时副本中找不到目标页面')
      const textBoards = new Map<string, string>()
      // Resolve all overrides while masters, shared styles and libraries still exist.
      for (const id of input.boardIds) {
        const layer = copy.getLayerWithID(id)
        if (!layer) throw new Error('临时副本中画板已失效')
        detach(layer)
        cancellation.check()
      }
      for (const otherPage of [...copy.pages]) {
        if (String(otherPage.id) !== input.pageId) otherPage.remove()
        else
          for (const layer of [...otherPage.layers])
            if (!selectedIds.has(String(layer.id))) layer.remove()
      }
      copy.selectedPage = page
      const layers = [...page.layers]
      if (
        layers.length !== selectedIds.size ||
        layers.some((layer) => !selectedIds.has(String(layer.id)))
      )
        throw new Error('画板过滤失败')
      for (const layer of layers) {
        if (layer.type === 'Text') {
          const id = String(layer.id)
          textBoards.set(wrapTextBoard(layer, page), id)
        }
        cancellation.check()
      }
      const previews = root + '/preview'
      directory(previews)
      sketch.export(page, {
        formats: 'png',
        scales: '1',
        output: previews,
        filename: 'preview.png',
        overwriting: true,
      })
      await save(copy, selected)
      cancellation.check()
      const unpacked = root + '/package'
      directory(unpacked)
      runTool('/usr/bin/unzip', ['-q', selected, '-d', unpacked])
      const doc = JSON.parse(readText(unpacked + '/document.json')) as Record<
        string,
        unknown
      >
      const pages = (doc.pages as { _ref: string }[]).map((ref) => {
        if (!/^pages\/[a-z0-9_-]+(?:\.json)?$/i.test(ref._ref))
          throw new Error('临时文档页面路径无效')
        const file =
          unpacked +
          '/' +
          ref._ref +
          (ref._ref.endsWith('.json') ? '' : '.json')
        return {
          file,
          raw: JSON.parse(readText(file)) as Record<string, unknown>,
        }
      })
      const rawPages = pages.map((p) => p.raw)
      if (textBoards.size) {
        const metaFile = unpacked + '/meta.json'
        const meta = JSON.parse(readText(metaFile)) as Record<string, unknown>
        restoreTextBoardIds(rawPages, meta, textBoards)
        writeText(metaFile, JSON.stringify(meta))
      }
      const pruned = prunePackage(doc, rawPages)
      writeText(unpacked + '/document.json', JSON.stringify(pruned.document))
      for (const page of pages) writeText(page.file, JSON.stringify(page.raw))
      directory(unpacked + '/images')
      const imageNames = array(
        NSFileManager.defaultManager().contentsOfDirectoryAtPath_error(
          unpacked + '/images',
          null,
        ),
      )
      for (const name of imageNames) {
        const relative = 'images/' + String(name)
        if (
          !pruned.imageReferences.has(relative) &&
          !pruned.imageReferences.has(
            relative.replace(/\.(png|jpe?g|gif|webp|avif|svg)$/i, ''),
          )
        )
          remove(unpacked + '/' + relative)
      }
      remove(unpacked + '/previews')
      directory(unpacked + '/previews')
      const generatedPreview = previews + '/preview.png'
      if (NSFileManager.defaultManager().fileExistsAtPath(generatedPreview))
        copyFile(generatedPreview, unpacked + '/previews/preview.png')
      // Sketch requires user.json; use an empty object rather than copying editor state.
      writeText(unpacked + '/user.json', '{}')
      runTool(
        '/usr/bin/zip',
        [
          '-q',
          '-r',
          '-X',
          output,
          'document.json',
          'meta.json',
          'user.json',
          'pages',
          'images',
          'previews',
        ],
        unpacked,
      )
      cancellation.check()
      await wait(0, cancellation)
      return { path: output, size: sizeOf(output), cleanup: () => remove(root) }
    } catch (error) {
      remove(root)
      throw error
    } finally {
      if (copy) {
        copy.sketchObject.updateChangeCount(NSChangeCleared)
        copy.close()
      }
      this.preparing = false
      try {
        source.sketchObject.windowForSheet()?.makeKeyAndOrderFront(null)
      } catch {
        /* source may have been closed by user */
      }
    }
  }
}
