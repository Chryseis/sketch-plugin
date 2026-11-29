import { describe, it, expect, vi } from 'vitest'
import {
  UploadCoordinator,
  type UploadApi,
} from '../src/host/application/upload-coordinator'
import { ApiError } from '../src/host/api/sketch-client'
import type { UploadInput, ParseTask } from '../src/contracts/model'
import type { Cancellation } from '../src/core/upload/rules'
const input: UploadInput = {
  documentId: 'd',
  pageId: 'p',
  boardIds: ['a'],
  projectId: 'p',
  name: 'Test',
  note: '',
}
const task: ParseTask = {
  id: 'upload',
  projectId: 'p',
  designId: 'design',
  versionId: 'version',
  status: 'succeeded',
  progress: 100,
  stage: '完成',
}
function setup(size = 17) {
  const api: UploadApi = {
    initialize: vi.fn(async () => ({
      uploadId: 'upload',
      chunkSize: 8,
      chunkCount: Math.ceil(size / 8),
    })),
    part: vi.fn(async (_p, _u, index) => ({
      index,
      size: Math.min(8, size - index * 8),
    })),
    complete: vi.fn(async () => task),
    task: vi.fn(async () => task),
    cancel: vi.fn(async () => undefined),
  }
  const cleanup = vi.fn(),
    files = {
      slice: vi.fn(
        (_path: string, offset: number, length: number) =>
          offset + ':' + length,
      ),
      remove: vi.fn(),
    }
  const documents = {
    prepare: vi.fn(async () => ({ path: 'snapshot', size, cleanup })),
  }
  const updates: string[] = []
  const coordinator = new UploadCoordinator(
    api,
    documents,
    files,
    async (_ms, c) => c.check(),
    (state) => updates.push(state.stage),
  )
  return { api, files, documents, cleanup, updates, coordinator }
}
describe('upload orchestration', () => {
  it('clears completed task tracking before accepting another upload', async () => {
    const s = setup(8)
    await s.coordinator.start(input)
    expect(s.coordinator.canTrack).toBe(true)
    s.coordinator.reset()
    expect(s.coordinator.state).toEqual({
      stage: 'idle',
      progress: 0,
      message: '',
    })
    expect(s.coordinator.canTrack).toBe(false)
    vi.mocked(s.api.complete).mockResolvedValueOnce({
      ...task,
      id: 'next-upload',
      designId: 'next-design',
    })
    await s.coordinator.start(input)
    expect(s.coordinator.state.task?.designId).toBe('next-design')
    expect(s.api.initialize).toHaveBeenCalledTimes(2)
  })
  it('rejects resetting an active upload without interrupting its selected document', async () => {
    const s = setup(8)
    const pending = s.coordinator.start(input)
    expect(() => s.coordinator.reset()).toThrow('等待')
    expect((await pending).stage).toBe('succeeded')
    expect(s.api.cancel).not.toHaveBeenCalled()
  })
  it('uploads exact sequential slices before a single merge and cleans files', async () => {
    const s = setup()
    expect((await s.coordinator.start(input)).stage).toBe('succeeded')
    expect(s.files.slice.mock.calls.map((c) => c.slice(1))).toEqual([
      [0, 8],
      [8, 8],
      [16, 1],
    ])
    expect(s.api.complete).toHaveBeenCalledTimes(1)
    expect(s.files.remove).toHaveBeenCalledTimes(3)
    expect(s.cleanup).toHaveBeenCalledOnce()
  })
  it('retries only the failed part using the identical immutable file', async () => {
    const s = setup(8)
    vi.mocked(s.api.part).mockRejectedValueOnce(new ApiError('timeout', 0))
    await s.coordinator.start(input)
    expect(s.api.initialize).toHaveBeenCalledOnce()
    expect(s.files.slice).toHaveBeenCalledOnce()
    expect(s.api.part).toHaveBeenCalledTimes(2)
    expect(s.api.complete).toHaveBeenCalledOnce()
  })
  it('does not merge a content conflict and cancels the server session', async () => {
    const s = setup()
    vi.mocked(s.api.part).mockRejectedValue(
      new ApiError('该分片已存在且内容不同', 409),
    )
    const result = await s.coordinator.start(input)
    expect(result.stage).toBe('failed')
    expect(s.api.part).toHaveBeenCalledOnce()
    expect(s.api.complete).not.toHaveBeenCalled()
    expect(s.api.cancel).toHaveBeenCalledOnce()
    expect(s.cleanup).toHaveBeenCalledOnce()
  })
  it('rejects oversized files before initializing a session', async () => {
    const s = setup(151 * 1024 * 1024)
    expect((await s.coordinator.start(input)).stage).toBe('failed')
    expect(s.api.initialize).not.toHaveBeenCalled()
    expect(s.cleanup).toHaveBeenCalledOnce()
  })
  it('cancels pending I/O and never merges', async () => {
    const s = setup()
    vi.mocked(s.api.part).mockImplementation(
      (_p, _u, _i, _path, c: Cancellation) =>
        new Promise((_resolve, reject) => {
          c.subscribe(() => reject(new Error('aborted')))
          queueMicrotask(() => s.coordinator.cancel())
        }),
    )
    expect((await s.coordinator.start(input)).stage).toBe('cancelled')
    expect(s.api.complete).not.toHaveBeenCalled()
    expect(s.api.cancel).toHaveBeenCalledOnce()
    expect(s.cleanup).toHaveBeenCalledOnce()
  })
  it('recovers a merge response lost after the server committed without duplicating a version', async () => {
    const s = setup(8)
    vi.mocked(s.api.complete).mockRejectedValue(new ApiError('timeout', 0))
    await s.coordinator.start(input)
    expect(s.api.task).toHaveBeenCalledWith('upload', expect.anything())
    expect(s.api.initialize).toHaveBeenCalledOnce()
    expect(s.coordinator.state.stage).toBe('succeeded')
    expect(s.api.cancel).not.toHaveBeenCalled()
  })
  it('passes an existing designId unchanged into version initialization', async () => {
    const s = setup(8)
    await s.coordinator.start({ ...input, designId: 'existing' })
    expect(s.api.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ designId: 'existing' }),
      8,
      expect.anything(),
    )
  })
  it('retains parse failure and historical task identity for tracking', async () => {
    const s = setup(8)
    vi.mocked(s.api.complete).mockResolvedValue({
      ...task,
      status: 'failed',
      error: 'invalid zip',
    })
    expect((await s.coordinator.start(input)).error).toBe('invalid zip')
    expect(s.api.cancel).not.toHaveBeenCalled()
  })
})
