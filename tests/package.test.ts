import { it, expect } from 'vitest'
import {
  prunePackage,
  restoreTextBoardIds,
} from '../src/core/selection/package'
it('keeps only selected resource dependencies and strips foreign masters', () => {
  const document = {
    foreignSymbols: [
      {
        symbolMaster: {
          name: 'Secret board',
          image: { _ref: 'images/secret' },
        },
      },
    ],
    layerStyles: {
      objects: [
        { do_objectID: 'used', style: { image: { _ref: 'images/used' } } },
        { do_objectID: 'unused', style: { image: { _ref: 'images/private' } } },
      ],
    },
    foreignTextStyles: [{ localSharedStyleID: 'unused' }],
  }
  const page = {
    layers: [
      {
        _class: 'artboard',
        layers: [
          {
            _class: 'group',
            sharedStyleID: 'used',
            image: { _ref: 'images/picture' },
          },
        ],
      },
    ],
  }
  const result = prunePackage(document, [page])
  expect(result.imageReferences).toEqual(
    new Set(['images/used', 'images/picture']),
  )
  expect(result.document.foreignSymbols).toEqual([])
  expect(document.layerStyles.objects).toHaveLength(1)
  expect(document.foreignTextStyles).toEqual([])
})
it('fails rather than emitting a document with unresolved symbols', () => {
  expect(() =>
    prunePackage({}, [{ layers: [{ _class: 'symbolInstance' }] }]),
  ).toThrow('展开不完整')
})

it('keeps a stable text board ID and a distinct editable child ID', () => {
  const text = { _class: 'text', do_objectID: 'text-id', name: '说明' }
  const frame = {
    _class: 'group',
    groupBehavior: 1,
    do_objectID: 'generated-id',
    layers: [text],
  }
  const board = { _class: 'artboard', do_objectID: 'board-id' }
  const page = { do_objectID: 'page-id', layers: [board, frame] }
  const meta = {
    pagesAndArtboards: {
      'page-id': {
        name: 'Page',
        artboards: {
          'board-id': { name: 'Board' },
          'generated-id': { name: '说明' },
        },
      },
    },
  }
  restoreTextBoardIds([page], meta, new Map([['generated-id', 'text-id']]))
  expect(page.layers.map((layer) => layer.do_objectID)).toEqual([
    'board-id',
    'text-id',
  ])
  expect(frame.layers[0].do_objectID).toBe('generated-id')
  expect(meta.pagesAndArtboards['page-id'].artboards).toEqual({
    'board-id': { name: 'Board' },
    'text-id': { name: '说明' },
  })
})

it('rejects an archive when a generated text board has lost its child', () => {
  const page = {
    layers: [
      {
        _class: 'group',
        groupBehavior: 1,
        do_objectID: 'generated-id',
        layers: [],
      },
    ],
  }
  expect(() =>
    restoreTextBoardIds([page], {}, new Map([['generated-id', 'text-id']])),
  ).toThrow('文字画板结构无效')
})
