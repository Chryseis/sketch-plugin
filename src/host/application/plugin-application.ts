import type { AppState } from '../../contracts/model'
import { createProjectSchema, type BridgeRequest } from '../../contracts/bridge'
import { editableProjects, assertSelection } from '../../core/selection/rules'
import { Cancellation, idleUpload } from '../../core/upload/rules'
import { uploadResultUrl } from '../../core/upload/result'
import { SketchApiClient } from '../api/sketch-client'
import { NativeHttpTransport } from '../native/http'
import { nativeFiles } from '../native/files'
import { wait } from '../native/timing'
import { SketchDocumentAdapter } from '../sketch/document-adapter'
import { UploadCoordinator } from './upload-coordinator'
import { SavedSession } from './saved-session'
import { KeychainSessionStore } from '../native/session-store'
import { openBrowser } from '../native/browser'
export class PluginApplication {
  readonly documents = new SketchDocumentAdapter()
  private transport = new NativeHttpTransport()
  private api: SketchApiClient
  private savedSession: SavedSession
  private restoreAttempted = false
  private uploads: UploadCoordinator
  private authenticating = false
  private authentication?: Cancellation
  private projectCreation?: Cancellation
  private previewEpoch = 0
  private listeners = new Set<(state: AppState) => void>()
  state: AppState
  constructor() {
    const baseUrl = __SKETCH_API_BASE_URL__
    this.state = {
      serviceUrl: baseUrl,
      user: null,
      snapshot: { projects: [], members: [], designs: [] },
      document: null,
      upload: idleUpload(),
    }
    this.api = new SketchApiClient(baseUrl, this.transport, () => {
      this.state.sessionNotice = undefined
      if (!this.authenticating) {
        try {
          this.savedSession.forget()
        } catch {
          this.state.sessionNotice =
            '登录已失效，但未能清除钥匙串记录，请检查钥匙串访问权限'
        }
      }
      this.state.user = null
      this.state.snapshot = { projects: [], members: [], designs: [] }
      this.emit()
    })
    this.savedSession = new SavedSession(this.api, new KeychainSessionStore())
    this.uploads = new UploadCoordinator(
      this.api,
      this.documents,
      nativeFiles,
      wait,
      (upload) => {
        this.state.upload = upload
        this.emit()
      },
    )
  }
  private restoreSession() {
    this.restoreAttempted = true
    this.authenticating = true
    const cancellation = new Cancellation()
    this.authentication = cancellation
    this.state.restoringSession = true
    this.state.sessionNotice = undefined
    this.emit()
    void this.savedSession
      .restore(cancellation)
      .then((result) => {
        cancellation.check()
        if (result) {
          this.state.user = result.user
          this.state.snapshot = result.snapshot
        }
      })
      .catch((error: unknown) => {
        if (cancellation.cancelled) {
          this.restoreAttempted = false
          this.state.sessionNotice = '登录恢复已取消，可点击重试恢复'
        } else {
          this.state.sessionNotice =
            '暂时无法恢复登录：' +
            (error instanceof Error ? error.message : '请稍后重试')
        }
      })
      .finally(() => {
        this.state.restoringSession = false
        this.authentication = undefined
        this.authenticating = false
        this.emit()
      })
  }
  subscribe(listener: (state: AppState) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private emit() {
    for (const listener of this.listeners) listener(this.state)
  }
  refreshBoards(thumbnails = true) {
    if (this.documents.suppressSelection) return
    this.state.document = this.documents.current(false)
    this.emit()
    const snapshot = this.state.document,
      epoch = ++this.previewEpoch
    if (thumbnails && snapshot)
      void this.documents
        .loadThumbnails(
          snapshot,
          () => epoch === this.previewEpoch,
          (document) => {
            this.state.document = document
            this.emit()
          },
        )
        .catch(() => undefined)
  }
  async execute(request: BridgeRequest): Promise<unknown> {
    switch (request.command) {
      case 'bootstrap':
        if (!this.restoreAttempted && !this.authenticating && !this.state.user)
          this.restoreSession()
        this.refreshBoards()
        return this.state
      case 'restoreSession':
        if (this.uploads.busy || this.authenticating || this.state.user)
          throw new Error('请等待当前操作结束后重试恢复')
        this.restoreSession()
        return this.state
      case 'requestLoginCode':
      case 'login': {
        if (
          this.uploads.busy ||
          this.authenticating ||
          this.projectCreation ||
          this.state.user
        )
          throw new Error('请等待当前操作结束后登录')
        this.authenticating = true
        const cancellation = new Cancellation()
        this.authentication = cancellation
        try {
          const { email } = request.payload
          if (request.command === 'requestLoginCode') {
            await this.api.requestLoginCode(email, cancellation)
            return
          }
          const { code } = request.payload
          this.restoreAttempted = true
          this.state.sessionNotice = undefined
          this.emit()
          const cookie = await this.api.exchangeLoginCode(
            email,
            code,
            cancellation,
          )
          const result = await this.savedSession.login(cookie, cancellation)
          cancellation.check()
          this.state.user = result.user
          this.state.snapshot = result.snapshot
          this.state.upload = idleUpload()
          if (!result.remembered)
            this.state.sessionNotice =
              '本次已登录，但未能保存登录状态；请检查 macOS 钥匙串访问权限'
          this.refreshBoards()
          this.emit()
          return { user: result.user, snapshot: result.snapshot }
        } catch (error) {
          this.api.clear()
          throw error
        } finally {
          this.authentication = undefined
          this.authenticating = false
        }
      }
      case 'logout': {
        if (this.uploads.busy || this.authenticating || this.projectCreation)
          throw new Error('请先停止当前任务再退出登录')
        this.authenticating = true
        try {
          await this.savedSession.logout()
          this.state.user = null
          this.state.snapshot = { projects: [], members: [], designs: [] }
          this.state.upload = idleUpload()
          this.state.sessionNotice = undefined
          this.emit()
          return this.state
        } finally {
          this.authenticating = false
        }
      }
      case 'boards':
        this.documents.invalidate()
        this.refreshBoards()
        return this.state.document
      case 'select': {
        if (this.uploads.busy || this.authenticating)
          throw new Error('上传时不能修改本次画板选择')
        this.state.document = this.documents.select(
          request.payload.documentId,
          request.payload.pageId,
          request.payload.boardIds,
        )
        this.emit()
        return this.state.document
      }
      case 'refresh':
        this.requireLogin()
        this.state.snapshot = await this.api.snapshot()
        this.emit()
        return this.state.snapshot
      case 'createProject': {
        this.requireLogin()
        if (this.uploads.busy || this.authenticating || this.projectCreation)
          throw new Error('请等待当前操作结束后新增项目')
        const input = createProjectSchema.parse(request.payload)
        const userId = this.state.user!.id
        const cancellation = new Cancellation()
        this.projectCreation = cancellation
        try {
          const project = await this.api.createProject(input, cancellation)
          cancellation.check()
          this.requireLogin()
          // The create endpoint returns only an ID and makes the actor the owner.
          // Publish the acknowledged project without a second request that could
          // fail after creation and encourage a duplicate submission.
          this.state.snapshot = {
            ...this.state.snapshot,
            projects: [
              ...this.state.snapshot.projects,
              { id: project.id, name: input.name, archived: false },
            ],
            members: [
              ...this.state.snapshot.members,
              { projectId: project.id, userId, role: 'owner' },
            ],
          }
          this.emit()
          return { projectId: project.id, snapshot: this.state.snapshot }
        } finally {
          this.projectCreation = undefined
        }
      }
      case 'upload': {
        this.requireLogin()
        if (this.uploads.busy || this.authenticating || this.projectCreation)
          throw new Error('已有上传任务正在进行')
        const input = request.payload
        assertSelection(
          this.documents.current(),
          input.documentId,
          input.pageId,
          input.boardIds,
        )
        if (
          !editableProjects(this.state.snapshot, this.state.user!.id).some(
            (p) => p.id === input.projectId,
          )
        )
          throw new Error('项目不存在、已归档或没有上传权限')
        if (
          input.designId &&
          !this.state.snapshot.designs.some(
            (d) => d.id === input.designId && d.projectId === input.projectId,
          )
        )
          throw new Error('设计稿不属于当前项目，请重新选择')
        // Start asynchronously; the bridge responds immediately while state events report progress.
        void this.uploads.start(input).then(async () => {
          if (this.api.authenticated)
            this.state.snapshot = await this.api
              .snapshot()
              .catch(() => this.state.snapshot)
          this.emit()
        })
        return this.uploads.state
      }
      case 'cancel':
        this.uploads.cancel()
        return this.uploads.state
      case 'continueUpload':
        this.requireLogin()
        if (this.authenticating) throw new Error('请等待当前操作结束')
        this.uploads.reset()
        this.refreshBoards()
        return this.state
      case 'openUploadResult': {
        this.requireLogin()
        const { stage, task } = this.state.upload
        if (stage !== 'succeeded' || task?.status !== 'succeeded')
          throw new Error('请等待设计稿上传并解析成功后查看')
        openBrowser(uploadResultUrl(task, __SKETCH_WEB_BASE_URL__))
        return
      }
      case 'track':
        this.requireLogin()
        if (!this.uploads.canTrack)
          throw new Error('没有可查询的解析任务，请重新上传')
        void this.uploads.track()
        return this.uploads.state
    }
  }
  private requireLogin() {
    if (!this.state.user || !this.api.authenticated) throw new Error('请先登录')
  }
  close() {
    this.authentication?.cancel()
    this.projectCreation?.cancel()
    this.previewEpoch++
    this.uploads.cancel()
  }
  dispose() {
    this.close()
    this.listeners.clear()
    this.api.clear()
    this.transport.close()
  }
}
