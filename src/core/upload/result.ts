import type { ParseTask } from '../../contracts/model'

export function uploadResultUrl(
  task: Pick<ParseTask, 'projectId' | 'designId'>,
  webBaseUrl: string,
) {
  if (!task.projectId || !task.designId)
    throw new Error('上传结果缺少项目或设计稿信息，请刷新任务状态')
  return (
    webBaseUrl.replace(/\/+$/, '') +
    '/#/projects/' +
    encodeURIComponent(task.projectId) +
    '/designs/' +
    encodeURIComponent(task.designId)
  )
}
