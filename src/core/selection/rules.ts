import type { BoardSnapshot, Snapshot } from '../../contracts/model'
export function normalizeBoardSelection(
  selected: readonly string[],
  ancestors: Readonly<Record<string, string | undefined>>,
  boardIds: readonly string[],
): string[] {
  const boards = new Set(boardIds),
    result = new Set<string>()
  for (const id of selected) {
    let current: string | undefined = id
    const visited = new Set<string>()
    while (current && !visited.has(current)) {
      if (boards.has(current)) {
        result.add(current)
        break
      }
      visited.add(current)
      current = ancestors[current]
    }
  }
  return boardIds.filter((id) => result.has(id))
}
export function editableProjects(snapshot: Snapshot, userId: string) {
  const editable = new Set(
    snapshot.members
      .filter(
        (m) =>
          m.userId === userId && (m.role === 'owner' || m.role === 'editor'),
      )
      .map((m) => m.projectId),
  )
  return snapshot.projects.filter((p) => !p.archived && editable.has(p.id))
}
export function assertSelection(
  current: BoardSnapshot | null,
  documentId: string,
  pageId: string,
  ids: readonly string[],
) {
  if (
    !current ||
    current.documentId !== documentId ||
    current.pageId !== pageId
  )
    throw new Error('文档或页面已切换，请重新选择画板')
  const available = new Set(current.boards.map((b) => b.id))
  if (
    !ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !available.has(id))
  )
    throw new Error('画板选择已失效，请刷新后重试')
}
