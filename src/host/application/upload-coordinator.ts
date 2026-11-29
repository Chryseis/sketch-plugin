import type {
  ParseTask,
  UploadInput,
  UploadState,
  UploadSession,
} from '../../contracts/model'
import { ApiError } from '../api/sketch-client'
import {
  Cancellation,
  CancelledError,
  chunkRange,
  idleUpload,
  MAX_FILE_BYTES,
  shouldRetry,
  validateSession,
} from '../../core/upload/rules'
export interface PreparedDocument {
  path: string
  size: number
  cleanup(): void
}
export interface DocumentPort {
  prepare(
    input: UploadInput,
    cancellation: Cancellation,
  ): Promise<PreparedDocument>
}
export interface FilePort {
  slice(path: string, offset: number, length: number): string
  remove(path: string): void
}
export interface UploadApi {
  initialize(
    input: UploadInput,
    size: number,
    cancellation: Cancellation,
  ): Promise<UploadSession>
  part(
    projectId: string,
    uploadId: string,
    index: number,
    path: string,
    cancellation: Cancellation,
  ): Promise<{ index: number; size: number }>
  complete(
    projectId: string,
    uploadId: string,
    cancellation: Cancellation,
  ): Promise<ParseTask>
  cancel(projectId: string, uploadId: string): Promise<unknown>
  task(id: string, cancellation: Cancellation): Promise<ParseTask>
}
export class UploadCoordinator {
  state: UploadState = idleUpload()
  private cancellation?: Cancellation
  private running = false
  private submitted = false
  private session?: UploadSession
  private input?: UploadInput
  constructor(
    private readonly api: UploadApi,
    private readonly documents: DocumentPort,
    private readonly files: FilePort,
    private readonly wait: (
      ms: number,
      cancellation: Cancellation,
    ) => Promise<void>,
    private readonly publish: (state: UploadState) => void,
  ) {}
  get canTrack() {
    return !!(this.state.task?.id || (this.submitted && this.session?.uploadId))
  }
  get busy() {
    return this.running
  }
  private set(state: UploadState) {
    this.state = state
    this.publish(state)
  }
  private async retry<T>(
    fn: () => Promise<T>,
    cancellation: Cancellation,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      cancellation.check()
      try {
        return await fn()
      } catch (error) {
        cancellation.check()
        if (
          attempt >= 2 ||
          !(error instanceof ApiError) ||
          !shouldRetry(error.code, error.message)
        )
          throw error
        await this.wait(500 * 2 ** attempt, cancellation)
      }
    }
  }
  async start(input: UploadInput) {
    if (this.running) throw new Error('已有上传任务正在进行')
    this.running = true
    this.submitted = false
    this.session = undefined
    this.input = { ...input, boardIds: [...input.boardIds] }
    const cancellation = new Cancellation()
    this.cancellation = cancellation
    let prepared: PreparedDocument | undefined
    try {
      this.set({
        stage: 'preparing',
        progress: 0,
        message: '正在生成所选画板文件…',
      })
      prepared = await this.documents.prepare(this.input, cancellation)
      cancellation.check()
      if (prepared.size < 1 || prepared.size > MAX_FILE_BYTES)
        throw new Error('生成文件为空或超过 150 MiB，请减少所选画板')
      // Initialization is not retried: an ambiguous response could create an orphan session.
      const session = await this.api.initialize(
        this.input,
        prepared.size,
        cancellation,
      )
      this.session = session
      validateSession(session, prepared.size)
      for (let index = 0; index < session.chunkCount; index++) {
        cancellation.check()
        const { offset, length } = chunkRange(
          prepared.size,
          session.chunkSize,
          index,
        )
        this.set({
          stage: 'uploading',
          progress: Math.floor((offset / prepared.size) * 100),
          message: '上传分片 ' + (index + 1) + ' / ' + session.chunkCount,
        })
        const path = this.files.slice(prepared.path, offset, length)
        try {
          const receipt = await this.retry(
            () =>
              this.api.part(
                input.projectId,
                session.uploadId,
                index,
                path,
                cancellation,
              ),
            cancellation,
          )
          if (receipt.index !== index || receipt.size !== length)
            throw new Error('分片确认结果与上传内容不一致')
        } finally {
          this.files.remove(path)
        }
      }
      cancellation.check()
      this.set({
        stage: 'merging',
        progress: 100,
        message: '分片上传完成，正在合并…',
      })
      this.submitted = true
      let task: ParseTask
      try {
        task = await this.retry(
          () =>
            this.api.complete(input.projectId, session.uploadId, cancellation),
          cancellation,
        )
      } catch (error) {
        cancellation.check()
        // Server uses uploadId as task id; recovering it cannot create another version.
        try {
          task = await this.api.task(session.uploadId, cancellation)
        } catch {
          throw error
        }
      }
      await this.poll(task, cancellation)
    } catch (error) {
      if (error instanceof CancelledError || cancellation.cancelled)
        this.set({
          stage: 'cancelled',
          progress: this.state.progress,
          message: this.submitted
            ? '已停止查看，服务端可能继续处理，可刷新状态'
            : '上传已取消',
        })
      else
        this.set({
          stage: 'failed',
          progress: this.state.progress,
          message: this.submitted
            ? '处理状态需确认，可点击刷新状态'
            : '上传失败',
          error: error instanceof Error ? error.message : '操作失败',
          task: this.state.task,
        })
      if (!this.submitted && this.session)
        await this.api
          .cancel(input.projectId, this.session.uploadId)
          .catch(() => undefined)
    } finally {
      try {
        prepared?.cleanup()
      } finally {
        this.running = false
        this.cancellation = undefined
      }
    }
    return this.state
  }
  private async poll(initial: ParseTask, cancellation: Cancellation) {
    let task = initial
    for (;;) {
      cancellation.check()
      if (task.status === 'succeeded') {
        this.set({
          stage: 'succeeded',
          progress: 100,
          message: '设计稿上传成功',
          task,
        })
        return
      }
      if (task.status === 'failed') {
        this.set({
          stage: 'failed',
          progress: task.progress,
          message: '设计稿解析失败',
          error: task.error || '请在系统中查看失败原因',
          task,
        })
        return
      }
      this.set({
        stage: 'parsing',
        progress: task.progress,
        message: task.stage || '正在解析…',
        task,
      })
      await this.wait(2000, cancellation)
      for (;;) {
        try {
          task = await this.api.task(task.id, cancellation)
          break
        } catch (error) {
          cancellation.check()
          if (
            !(error instanceof ApiError) ||
            !shouldRetry(error.code, error.message)
          )
            throw error
          this.set({
            ...this.state,
            connectionLost: true,
            message: '连接中断，正在恢复查询…',
          })
          await this.wait(4000, cancellation)
        }
      }
    }
  }
  cancel() {
    this.cancellation?.cancel()
    return this.state
  }
  reset() {
    if (this.running) throw new Error('请等待当前上传任务结束')
    this.submitted = false
    this.session = undefined
    this.input = undefined
    this.set(idleUpload())
  }
  async track() {
    if (this.running) return this.state
    const id =
      this.state.task?.id ||
      (this.submitted ? this.session?.uploadId : undefined)
    if (!id) throw new Error('没有可查询的解析任务')
    this.running = true
    const cancellation = new Cancellation()
    this.cancellation = cancellation
    try {
      await this.poll(await this.api.task(id, cancellation), cancellation)
    } catch (error) {
      this.set({
        ...this.state,
        stage: cancellation.cancelled ? 'cancelled' : 'failed',
        message: cancellation.cancelled ? '已停止查看' : '查询失败',
        error: error instanceof Error ? error.message : '查询失败',
      })
    } finally {
      this.running = false
      this.cancellation = undefined
    }
    return this.state
  }
}
