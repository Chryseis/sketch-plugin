import sketch from 'sketch/dom'
import { createFiber } from 'sketch/async'
import { SketchDocumentAdapter } from '../src/host/sketch/document-adapter'
import { Cancellation, CancelledError } from '../src/core/upload/rules'
import {
  copyFile,
  writeText,
  nativeFiles,
  sizeOf,
} from '../src/host/native/files'
import { SketchApiClient } from '../src/host/api/sketch-client'
import { NativeHttpTransport } from '../src/host/native/http'
import { KeychainSessionStore } from '../src/host/native/session-store'
import { SavedSession } from '../src/host/application/saved-session'
import {
  UploadCoordinator,
  type PreparedDocument,
} from '../src/host/application/upload-coordinator'
import { wait } from '../src/host/native/timing'
export function onRun(context: any) {
  const fiber = createFiber()
  const run = async () => {
    let source: any
    let reopened: any
    let prepared: PreparedDocument | undefined
    let transport: NativeHttpTransport | undefined
    let savedSession: SavedSession | undefined
    let restoredTransport: NativeHttpTransport | undefined
    try {
      const output = String(context.output)
      source = new sketch.Document()
      const page = source.selectedPage
      page.name = 'Selected page'
      const master = new sketch.SymbolMaster({
        name: 'Private symbol source',
        parent: page,
        frame: { x: 0, y: 500, width: 100, height: 40 },
        layers: [
          {
            type: 'Text',
            text: 'Original label',
            frame: { x: 0, y: 0, width: 95, height: 30 },
          },
        ],
      })
      const innerMaster = new sketch.SymbolMaster({
        name: 'Inner symbol',
        parent: page,
        frame: { x: 0, y: 600, width: 100, height: 30 },
        layers: [
          {
            type: 'Text',
            text: 'Nested label',
            frame: { x: 0, y: 0, width: 95, height: 25 },
          },
        ],
      })
      const innerInstance = innerMaster.createNewInstance()
      innerInstance.parent = master
      innerInstance.frame.y = 32
      const board = new sketch.Group.Frame({
        name: 'Selected desktop',
        parent: page,
        frame: { x: 0, y: 0, width: 360, height: 240 },
        style: { fills: ['#F2F6FF'] },
        layers: [
          {
            type: 'Text',
            text: 'Unsaved selected content',
            frame: { x: 20, y: 20, width: 300, height: 40 },
          },
        ],
      })
      const instance = master.createNewInstance()
      instance.parent = board
      instance.frame.x = 20
      instance.frame.y = 90
      const override = instance.overrides.find(
        (item: any) => item.property === 'stringValue',
      )
      if (override) override.value = 'Edited override'
      const ignored = new sketch.Group.Frame({
        name: 'SECRET unselected board',
        parent: page,
        frame: { x: 450, y: 0, width: 300, height: 240 },
        layers: [
          {
            type: 'Text',
            text: 'SECRET content must not upload',
            frame: { x: 0, y: 0, width: 200, height: 40 },
          },
        ],
      })
      const seed = new sketch.Text({
        name: 'Standalone text',
        text: '中文说明',
      })
      const rawText = sketch.export(seed, { formats: 'json', output: false })
      const [run] = rawText.attributedString.attributes
      rawText.attributedString.attributes = [
        { ...run, length: 2 },
        {
          ...run,
          location: 2,
          length: 2,
          attributes: {
            ...run.attributes,
            MSAttributedStringColorAttribute: {
              _class: 'color',
              alpha: 1,
              red: 1,
              green: 0,
              blue: 0,
            },
          },
        },
      ]
      const text = sketch.fromSketchJSON(rawText)
      text.parent = page
      text.frame.x = -40
      text.frame.y = 320
      text.transform.rotation = 30
      const ignoredText = new sketch.Text({
        parent: page,
        text: 'SECRET standalone text',
      })
      const ordinaryGroup = new sketch.Group({ parent: page })
      new sketch.Text({
        parent: ordinaryGroup,
        text: 'SECRET grouped text',
      })
      const imageShape = new sketch.ShapePath({
        name: 'Image seed',
        parent: board,
        frame: { x: 250, y: 100, width: 40, height: 40 },
        style: { fills: ['#3478F6'] },
      })
      sketch.export(imageShape, {
        formats: 'png',
        output,
        filename: 'fixture.png',
        overwriting: true,
      })
      new sketch.Image({
        name: 'Selected bitmap',
        parent: board,
        image: output + '/fixture.png',
        frame: { x: 250, y: 160, width: 40, height: 40 },
      })
      const privateImage = new sketch.ShapePath({
        name: 'Private image seed',
        parent: ignored,
        frame: { x: 200, y: 100, width: 30, height: 30 },
        style: { fills: ['#F67834'] },
      })
      sketch.export(privateImage, {
        formats: 'png',
        output,
        filename: 'private-fixture.png',
        overwriting: true,
      })
      new sketch.Image({
        name: 'Private bitmap',
        parent: ignored,
        image: output + '/private-fixture.png',
        frame: { x: 200, y: 160, width: 30, height: 30 },
      })
      const otherPage = new sketch.Page({
        name: 'SECRET other page',
        parent: source,
      })
      new sketch.Group.Frame({
        name: 'Other page frame',
        parent: otherPage,
        frame: { x: 0, y: 0, width: 200, height: 200 },
      })
      new sketch.Text({ parent: otherPage, text: 'SECRET other page text' })
      source.selectedPage = page
      const adapter = new SketchDocumentAdapter(() => source)
      source.selectedLayers.clear()
      text.selected = true
      const canvasSelection = adapter.current()
      const availableIds = [board, ignored, text, ignoredText].map((layer) =>
        String(layer.id),
      )
      if (
        canvasSelection?.boards.length !== availableIds.length ||
        !canvasSelection.boards.every(({ id }) => availableIds.includes(id)) ||
        canvasSelection.selectedIds.join() !== String(text.id)
      )
        throw new Error('Standalone text collection or selection failed')
      let textThumbnail: string | undefined
      await adapter.loadThumbnails(
        canvasSelection,
        () => true,
        ({ boards }) => {
          textThumbnail = boards.find(({ id }) => id === text.id)?.thumbnail
        },
      )
      if (!textThumbnail) throw new Error('Standalone text thumbnail failed')
      const snapshot = adapter.select(source.id, page.id, [board.id, text.id])
      if (snapshot?.selectedIds.join() !== [board.id, text.id].join())
        throw new Error('Standalone text could not be selected from the panel')

      const textStyle = (layer: any) =>
        sketch.export(layer, { formats: 'json', output: false })
          .attributedString
      const canvasOrigin = (layer: any) =>
        new sketch.Rectangle(0, 0, 0, 0).changeBasis({ from: layer })
      const originalTextStyle = textStyle(text)
      const originalTextOrigin = canvasOrigin(text)
      const originalRotation = text.transform.rotation
      function canonical(value: any): any {
        if (Array.isArray(value)) return value.map(canonical)
        if (!value || typeof value !== 'object') return value
        return Object.keys(value)
          .sort()
          .reduce((result: any, key) => {
            if (key !== 'layerListExpandedType')
              result[key] = canonical(value[key])
            return result
          }, {})
      }
      const contentSignature = (document: any) =>
        JSON.stringify(
          canonical(
            document.pages.map((p: any) =>
              sketch.export(p, { formats: 'json', output: false }),
            ),
          ),
        )
      const sourceBefore = contentSignature(source)
      const sourcePathBefore = source.path
      const undoNameBefore = String(
        source.sketchObject.undoManager()?.undoActionName() || '',
      )
      const input = {
        documentId: String(source.id),
        pageId: String(page.id),
        boardIds: snapshot.selectedIds,
        projectId: '00000000-0000-4000-8000-000000000001',
        name: 'Smoke',
        note: '',
      }
      const cancellation = new Cancellation()
      const cancelled = adapter.prepare(input, cancellation)
      cancellation.cancel()
      try {
        prepared = await cancelled
        throw new Error('Cancelled text board preparation returned a file')
      } catch (error) {
        if (!(error instanceof CancelledError) || adapter.suppressSelection)
          throw error
      }
      prepared = await adapter.prepare(input, new Cancellation())
      copyFile(prepared.path, output + '/selected.sketch')
      const preserved =
        contentSignature(source) === sourceBefore &&
        source.path === sourcePathBefore &&
        String(source.sketchObject.undoManager()?.undoActionName() || '') ===
          undoNameBefore
      const sourcePath = source.path
      const pointer = MOPointer.alloc().init()
      const native =
        NSDocumentController.sharedDocumentController().openDocumentWithContentsOfURL_display_error(
          NSURL.fileURLWithPath(output + '/selected.sketch'),
          false,
          pointer,
        )
      if (!native || pointer.value())
        throw new Error('Saved selected document cannot reopen')
      reopened = sketch.Document.fromNative(native)
      const reopenedJSON = JSON.stringify(
        reopened.pages.map((p: any) =>
          sketch.export(p, { formats: 'json', output: false }),
        ),
      )
      const reopenedSnapshot = new SketchDocumentAdapter(
        () => reopened,
      ).current(false)
      if (reopenedSnapshot?.boards.length !== 2)
        throw new Error('Reopened document board enumeration failed')
      const topLayers = reopened.pages[0].layers
      if (
        reopened.pages.length !== 1 ||
        topLayers.length !== 2 ||
        reopenedJSON.includes('SECRET')
      )
        throw new Error(
          'Selected file contains unrelated content: ' +
            JSON.stringify({
              pages: reopened.pages.length,
              topLayers: topLayers.length,
              secret: reopenedJSON.includes('SECRET'),
            }),
        )
      const textBoard = topLayers.find((layer: any) => layer.id === text.id)
      const reopenedText = textBoard?.layers?.[0]
      const reopenedOrigin = reopenedText && canvasOrigin(reopenedText)
      if (
        !textBoard?.isFrame ||
        textBoard.layers.length !== 1 ||
        textBoard.name !== text.name ||
        textBoard.clipsContents ||
        textBoard.background.enabled ||
        !reopenedText ||
        reopenedText.id === text.id ||
        reopenedText.text !== '中文说明' ||
        reopenedText.transform.rotation !== originalRotation ||
        originalTextStyle.attributes.length < 2 ||
        JSON.stringify(canonical(textStyle(reopenedText))) !==
          JSON.stringify(canonical(originalTextStyle)) ||
        Math.abs(reopenedOrigin.x - originalTextOrigin.x) > 0.01 ||
        Math.abs(reopenedOrigin.y - originalTextOrigin.y) > 0.01
      )
        throw new Error(
          'Reopened text board lost its ID, contents, style or position',
        )
      if (!preserved || !source.getLayerWithID(ignored.id)) {
        writeText(output + '/before.json', sourceBefore)
        writeText(
          output + '/after.json',
          JSON.stringify(
            source.pages.map((p: any) =>
              sketch.export(p, { formats: 'json', output: false }),
            ),
          ),
        )
        throw new Error(
          'Source document was mutated: ' +
            JSON.stringify({
              preserved,
              contentEqual: contentSignature(source) === sourceBefore,
              sourcePathBefore: sourcePathBefore || null,
              sourcePathAfter: source.path || null,
              undoNameBefore,
              undoNameAfter: String(
                source.sketchObject.undoManager()?.undoActionName() || '',
              ),
              ignoredExists: !!source.getLayerWithID(ignored.id),
            }),
        )
      }
      const result: Record<string, unknown> = {
        ok: true,
        documentId: String(source.id),
        selectedBoardId: String(board.id),
        textBoardId: String(text.id),
        selectedBoards: snapshot.boards.length,
        thumbnailGenerated: !!snapshot.boards[0]?.thumbnail,
        originalPreserved: preserved,
        sourcePath: sourcePath || null,
        pages: reopened.pages.length,
        topLayers: topLayers.length,
        overridePresent: reopenedJSON.includes('Edited override'),
        nestedSymbolPresent: reopenedJSON.includes('Nested label'),
        outputBytes: prepared.size,
        selectedClass: String(topLayers[0].type),
      }
      prepared.cleanup()

      // The new version comes from a text-only canvas with the same page and text IDs.
      for (const layer of [...page.layers]) {
        if (layer.id !== text.id) layer.remove()
      }
      text.text = '更新说明'
      const allTextIds = adapter.current()?.boards.map(({ id }) => id)
      if (allTextIds?.join() !== String(text.id))
        throw new Error('Text-only page could not use all-boards mode')
      const update = {
        ...input,
        boardIds: allTextIds,
        designId: '00000000-0000-4000-8000-000000000002',
      }
      prepared = await adapter.prepare(update, new Cancellation())
      copyFile(prepared.path, output + '/text-update.sketch')
      prepared.cleanup()
      if (context.baseUrl) {
        transport = new NativeHttpTransport()
        const baseUrl = String(context.baseUrl)
        try {
          await transport.send({
            url: baseUrl + '/redirect',
            method: 'GET',
            headers: { Accept: 'application/json' },
          })
          throw new Error('Unexpected API redirect')
        } catch (error) {
          if (
            !(error instanceof Error && 'code' in error && error.code === 307)
          )
            throw error
          result.redirectRejected = true
        }
        const api = new SketchApiClient(baseUrl, transport)
        const keychain = new KeychainSessionStore(
          'cn.chryseis.sketch-plugin.smoke.' + String(context.stamp),
        )
        savedSession = new SavedSession(api, keychain)
        const cancellation = new Cancellation()
        const email = 'member@example.test'
        await api.requestLoginCode(email, cancellation)
        const cookie = await api.exchangeLoginCode(
          email,
          '012345',
          cancellation,
        )
        const loggedIn = await savedSession.login(cookie, cancellation)
        result.nativeLogin = loggedIn.user.id === '1' && loggedIn.remembered
        restoredTransport = new NativeHttpTransport()
        const restoredApi = new SketchApiClient(baseUrl, restoredTransport)
        const restored = new SavedSession(restoredApi, keychain)
        result.restoredSession =
          (await restored.restore(cancellation))?.user.id === '1'
        const coordinator = new UploadCoordinator(
          api,
          {
            prepare: async ({ designId }) => {
              const path =
                output + (designId ? '/text-update.sketch' : '/selected.sketch')
              return { path, size: sizeOf(path), cleanup: () => {} }
            },
          },
          nativeFiles,
          wait,
          () => {},
        )
        for (const upload of [input, update]) {
          const uploaded = await coordinator.start(upload)
          if (uploaded.stage !== 'succeeded')
            throw new Error('Native upload failed: ' + uploaded.error)
        }
        result.nativeUpload = true
        await savedSession.logout()
        try {
          await restoredApi.snapshot()
        } catch (error) {
          result.nativeLogout =
            !restoredApi.authenticated &&
            error instanceof Error &&
            'code' in error &&
            error.code === 401
        }
        result.nativeLogout =
          result.nativeLogout && keychain.read(baseUrl) === null
      }
      writeText(output + '/result.json', JSON.stringify(result, null, 2))
    } catch (error) {
      writeText(
        String(context.output) + '/result.json',
        JSON.stringify(
          {
            ok: false,
            error: String(error),
            nativeReason: (error as any)?.nativeException
              ? String((error as any).nativeException.reason())
              : undefined,
            stack: error instanceof Error ? error.stack : null,
          },
          null,
          2,
        ),
      )
    } finally {
      prepared?.cleanup()
      try {
        savedSession?.forget()
      } catch {
        // The failed Keychain operation has already been reported in the result.
      }
      restoredTransport?.close()
      transport?.close()
      reopened?.close()
      if (source) {
        source.sketchObject.updateChangeCount(NSChangeCleared)
        source.close()
      }
      fiber.cleanup()
    }
  }
  void run()
}
