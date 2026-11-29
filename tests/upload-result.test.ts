import { expect, it } from 'vitest'
import { uploadResultUrl } from '../src/core/upload/result'

it.each([
  'https://staging.example.test/sketch',
  'https://app.example.test/sketch',
])('builds the returned project and design route on %s', (webBaseUrl) => {
  expect(
    uploadResultUrl(
      { projectId: 'project-1', designId: 'new-design' },
      webBaseUrl,
    ),
  ).toBe(webBaseUrl + '/#/projects/project-1/designs/new-design')
  expect(
    uploadResultUrl(
      { projectId: 'project-1', designId: 'new-design' },
      webBaseUrl + '/',
    ),
  ).toBe(webBaseUrl + '/#/projects/project-1/designs/new-design')
})

it('encodes route segments and rejects missing upload result ids', () => {
  const webBaseUrl = 'https://staging.example.test/sketch'
  expect(
    uploadResultUrl({ projectId: 'a/b', designId: 'c?#d' }, webBaseUrl),
  ).toBe(
    'https://staging.example.test/sketch/#/projects/a%2Fb/designs/c%3F%23d',
  )
  for (const task of [
    { projectId: '', designId: 'd' },
    { projectId: 'p', designId: '' },
  ])
    expect(() => uploadResultUrl(task, webBaseUrl)).toThrow('缺少')
})
