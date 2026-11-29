import { describe, it, expect } from 'vitest'
import {
  normalizeBoardSelection,
  editableProjects,
  assertSelection,
} from '../src/core/selection/rules'
import {
  chunkRange,
  validateSession,
  shouldRetry,
  Cancellation,
  CancelledError,
  MAX_FILE_BYTES,
} from '../src/core/upload/rules'
import { normalizeBaseUrl } from '../src/host/api/sketch-client'
import { requestSchema } from '../src/contracts/bridge'
describe('selection boundaries', () => {
  it('normalizes nested children, deduplicates and keeps canvas order', () => {
    expect(
      normalizeBoardSelection(
        ['text', 'a', 'nested', 'outside'],
        { text: 'nested', nested: 'a' },
        ['b', 'a'],
      ),
    ).toEqual(['a'])
  })
  it('terminates on malformed ancestor cycles', () => {
    expect(normalizeBoardSelection(['x'], { x: 'y', y: 'x' }, ['a'])).toEqual(
      [],
    )
  })
  it('requires matching frozen document and page', () => {
    expect(() => assertSelection(null, 'd', 'p', ['a'])).toThrow('文档')
    expect(() =>
      assertSelection(
        {
          documentId: 'd',
          documentName: '',
          pageId: 'p',
          selectedIds: [],
          boards: [],
        },
        'd',
        'p',
        ['a'],
      ),
    ).toThrow('失效')
  })
  it('excludes archived and read-only projects even for a global admin', () => {
    expect(
      editableProjects(
        {
          projects: [
            { id: 'p', name: 'P', archived: false },
            { id: 'q', name: 'Q', archived: true },
          ],
          members: [
            { projectId: 'p', userId: 'u', role: 'viewer' },
            { projectId: 'q', userId: 'u', role: 'owner' },
          ],
          designs: [],
        },
        'u',
      ),
    ).toEqual([])
  })
})
describe('chunk protocol', () => {
  it.each([
    [1, 8, 0, 0, 1],
    [16, 8, 1, 8, 8],
    [17, 8, 2, 16, 1],
    [MAX_FILE_BYTES, 8 * 1024 * 1024, 18, 144 * 1024 * 1024, 6 * 1024 * 1024],
  ])('slices exact bytes for size %i', (size, width, index, offset, length) => {
    expect(chunkRange(size, width, index)).toEqual({ offset, length })
  })
  it('rejects impossible server sessions and indexes', () => {
    expect(() =>
      validateSession({ uploadId: 'x', chunkSize: 8, chunkCount: 3 }, 16),
    ).toThrow()
    expect(() => chunkRange(16, 8, 2)).toThrow()
    expect(() => chunkRange(0, 8, 0)).toThrow()
  })
  it('does not retry data conflicts or forbidden responses', () => {
    expect(shouldRetry(409, '该分片已存在且内容不同')).toBe(false)
    expect(shouldRetry(409, '上传正在处理中')).toBe(true)
    expect(shouldRetry(403, '无权限')).toBe(false)
  })
  it('cancellation notifies once and is checked before I/O', () => {
    const c = new Cancellation()
    let n = 0
    c.subscribe(() => n++)
    c.cancel()
    c.cancel()
    expect(n).toBe(1)
    expect(() => c.check()).toThrow(CancelledError)
  })
})
describe('untrusted bridge boundary', () => {
  it('rejects arbitrary commands, paths and cross-shape payloads', () => {
    expect(
      requestSchema.safeParse({
        id: '1',
        command: 'eval',
        payload: { script: 'anything' },
      }).success,
    ).toBe(false)
    expect(
      requestSchema.safeParse({
        id: '1',
        command: 'configure',
        payload: { baseUrl: 'https://host', token: 'secret' },
      }).success,
    ).toBe(false)
  })
  it('rejects file-path-like document names', () => {
    expect(
      requestSchema.safeParse({
        id: '1',
        command: 'upload',
        payload: {
          documentId: 'd',
          pageId: 'p',
          boardIds: ['a'],
          projectId: '00000000-0000-4000-8000-000000000001',
          name: '../secret',
          note: '',
        },
      }).success,
    ).toBe(false)
  })
  it('rejects attempts to change the build-time endpoint through the bridge', () => {
    expect(
      requestSchema.safeParse({
        id: '1',
        command: 'configure',
        payload: { baseUrl: 'https://api.example.test/api' },
      }).success,
    ).toBe(false)
  })
  it('permits HTTPS and loopback development; disallows URL credentials and queries', () => {
    expect(normalizeBaseUrl(' https://kit.example.com/api/ ')).toBe(
      'https://kit.example.com/api',
    )
    expect(normalizeBaseUrl('http://127.0.0.1:7001')).toBe(
      'http://127.0.0.1:7001',
    )
    for (const url of [
      'http://remote.com',
      'https://user:pass@host',
      'file:///tmp/a',
      'https://host?x=1',
      '',
      'http://api.example.test.evil.com',
      'http://api.example.test@evil.com',
      'http://api.example.test/path',
    ])
      expect(() => normalizeBaseUrl(url)).toThrow()
  })
})

it('uses a safe current-document filename independently of an existing design name', async () => {
  const { fileStem } = await import('../src/core/upload/rules')
  expect(fileStem('官网/首页\\Desktop')).toBe('官网-首页-Desktop')
  expect(fileStem('a'.repeat(120))).toHaveLength(80)
  expect(fileStem('   ')).toBe('设计稿')
})
