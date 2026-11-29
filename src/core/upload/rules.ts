import type { UploadSession, UploadStage } from '../../contracts/model'
export const MAX_FILE_BYTES = 150 * 1024 * 1024
export const idleUpload = () => ({
  stage: 'idle' as const,
  progress: 0,
  message: '',
})
export const activeStages: readonly UploadStage[] = [
  'preparing',
  'uploading',
  'merging',
  'parsing',
]
export function isActive(stage: UploadStage) {
  return activeStages.includes(stage)
}
export function chunkRange(size: number, chunkSize: number, index: number) {
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    !Number.isSafeInteger(chunkSize) ||
    chunkSize < 1 ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= Math.ceil(size / chunkSize)
  )
    throw new Error('无效分片参数')
  const offset = index * chunkSize
  return { offset, length: Math.min(chunkSize, size - offset) }
}
export function validateSession(session: UploadSession, size: number) {
  if (
    !session.uploadId ||
    !Number.isSafeInteger(session.chunkSize) ||
    session.chunkSize < 1 ||
    session.chunkSize > 32 * 1024 * 1024 ||
    session.chunkCount !== Math.ceil(size / session.chunkSize)
  )
    throw new Error('服务端返回了无效的分片参数')
}
export function shouldRetry(code: number, message: string) {
  return (
    code === 0 ||
    code === 408 ||
    code === 429 ||
    code >= 500 ||
    (code === 409 && /处理中|正在处理|锁|busy|processing/i.test(message))
  )
}
export class CancelledError extends Error {
  constructor() {
    super('操作已取消')
    this.name = 'CancelledError'
  }
}
export class Cancellation {
  private callbacks = new Set<() => void>()
  cancelled = false
  cancel() {
    if (this.cancelled) return
    this.cancelled = true
    for (const fn of this.callbacks) fn()
    this.callbacks.clear()
  }
  check() {
    if (this.cancelled) throw new CancelledError()
  }
  subscribe(fn: () => void) {
    if (this.cancelled) {
      fn()
      return () => {}
    }
    this.callbacks.add(fn)
    return () => {
      this.callbacks.delete(fn)
    }
  }
}

export function fileStem(value: string): string {
  const clean = Array.from(value)
    .filter((char) => char.charCodeAt(0) >= 32)
    .join('')
    .replace(/[/\\]/g, '-')
    .trim()
    .slice(0, 80)
  return clean || '设计稿'
}
