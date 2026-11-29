import type { AppState } from '../../contracts/model'
import type { CommandMap } from '../../contracts/bridge'
import { createProjectSchema } from '../../contracts/bridge'
import { uploadResultUrl } from '../../core/upload/result'
const state: AppState = {
  serviceUrl: 'http://localhost:7001/api',
  user: null,
  snapshot: {
    projects: [
      { id: 'project-demo', name: '品牌官网 · Website', archived: false },
    ],
    members: [{ projectId: 'project-demo', userId: 'demo', role: 'owner' }],
    designs: [
      {
        id: 'design-demo',
        projectId: 'project-demo',
        name: '官网首页 · 设计稿',
      },
    ],
  },
  document: {
    documentId: 'document-demo',
    pageId: 'page-demo',
    documentName: '品牌官网',
    selectedIds: ['board-1', 'board-2'],
    boards: [
      { id: 'board-1', name: '首页 / Desktop', width: 1440, height: 1024 },
      { id: 'board-2', name: '产品详情 / Desktop', width: 1440, height: 1024 },
      { id: 'board-3', name: '联系我们 / Desktop', width: 1440, height: 900 },
    ],
  },
  upload: { stage: 'idle', progress: 0, message: '' },
}
if (new URLSearchParams(window.location.search).get('preview') === 'result') {
  state.user = { id: 'demo', name: 'Allen', active: true }
  state.upload = {
    stage: 'succeeded',
    progress: 100,
    message: '设计稿上传成功',
    task: {
      id: 'upload-demo',
      projectId: 'project-demo',
      designId: 'design-demo',
      versionId: 'version-demo',
      status: 'succeeded',
      stage: '完成',
      progress: 100,
    },
  }
}
for (const [index, board] of state.document!.boards.entries()) {
  board.thumbnail =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="110" viewBox="0 0 160 110"><rect width="160" height="110" fill="' +
        (index % 2 ? '#eff4fb' : '#ffffff') +
        '"/><rect x="15" y="14" width="44" height="5" fill="#65719a"/><rect x="15" y="35" width="100" height="9" fill="#cbd4e7"/><rect x="15" y="51" width="76" height="4" fill="#e1e5ef"/><rect x="15" y="72" width="58" height="24" rx="3" fill="#e7eef9"/><rect x="80" y="72" width="58" height="24" rx="3" fill="#e7eef9"/></svg>',
    )
}
export async function previewRequest<C extends keyof CommandMap>(
  command: C,
  payload: CommandMap[C]['input'],
): Promise<unknown> {
  if (command === 'requestLoginCode') return
  if (command === 'login') {
    state.user = { id: 'demo', name: 'Allen', active: true }
    return { user: state.user, snapshot: state.snapshot }
  }
  if (command === 'logout') state.user = null
  if (command === 'select' && state.document)
    state.document = {
      ...state.document,
      selectedIds: (payload as CommandMap['select']['input']).boardIds,
    }
  if (command === 'refresh') return state.snapshot
  if (command === 'createProject') {
    const input = createProjectSchema.parse(payload)
    if (!state.user) throw new Error('请先登录')
    const projectId = crypto.randomUUID()
    state.snapshot = {
      ...state.snapshot,
      projects: [
        ...state.snapshot.projects,
        { id: projectId, name: input.name, archived: false },
      ],
      members: [
        ...state.snapshot.members,
        { projectId, userId: state.user.id, role: 'owner' },
      ],
    }
    return { projectId, snapshot: state.snapshot }
  }
  if (command === 'boards' || command === 'select') return state.document
  if (command === 'continueUpload')
    state.upload = { stage: 'idle', progress: 0, message: '' }
  if (command === 'openUploadResult') {
    if (state.upload.stage !== 'succeeded' || !state.upload.task)
      throw new Error('请等待设计稿上传并解析成功后查看')
    window.open(
      uploadResultUrl(state.upload.task, 'http://localhost:7004'),
      '_blank',
      'noopener,noreferrer',
    )
    return
  }
  if (command === 'upload')
    throw new Error('浏览器预览不执行上传，请在 Sketch 中验证')
  return { ...state }
}
