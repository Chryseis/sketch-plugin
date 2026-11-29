import { useEffect, useMemo, useState } from 'react'
import type { AppState } from '../../../contracts/model'
import { editableProjects } from '../../../core/selection/rules'
import { isActive, fileStem } from '../../../core/upload/rules'
import { bridge } from '../../shared/bridge-client'
import { Icon } from '../../shared/Icon'
import { CreateProjectForm } from './CreateProjectForm'
export function UploadPage({
  state,
  onState,
  onError,
}: {
  state: AppState
  onState(state: Partial<AppState>): void
  onError(error: unknown): void
}) {
  const [mode, setMode] = useState<'selected' | 'all'>('selected'),
    [projectId, setProjectId] = useState(''),
    [designId, setDesignId] = useState(''),
    [name, setName] = useState(
      state.document ? fileStem(state.document.documentName) : '',
    ),
    [note, setNote] = useState(''),
    [picker, setPicker] = useState<
      'project' | 'design' | 'createProject' | null
    >(null),
    [search, setSearch] = useState(''),
    [working, setWorking] = useState(false)
  const doc = state.document,
    upload = state.upload,
    busy = isActive(upload.stage) || working
  const projects = useMemo(
    () => editableProjects(state.snapshot, state.user!.id),
    [state.snapshot, state.user],
  )
  const project = projects.find((p) => p.id === projectId),
    designs = state.snapshot.designs.filter((d) => d.projectId === projectId),
    design = designs.find((d) => d.id === designId)
  const ids =
    mode === 'all' ? doc?.boards.map((b) => b.id) || [] : doc?.selectedIds || []
  const documentName = doc?.documentName
  useEffect(() => {
    setMode('selected')
    setName(documentName ? fileStem(documentName) : '')
  }, [doc?.documentId, doc?.pageId, documentName])
  useEffect(() => {
    if (!projects.some((p) => p.id === projectId)) {
      setProjectId('')
      setDesignId('')
    }
  }, [projects, projectId])
  useEffect(() => {
    if (designId && !designs.some((d) => d.id === designId)) setDesignId('')
  }, [designId, designs])
  async function select(nextIds: string[]) {
    if (!doc || busy) return
    setMode('selected')
    try {
      const document = await bridge.request('select', {
        documentId: doc.documentId,
        pageId: doc.pageId,
        boardIds: nextIds,
      })
      onState({ document })
    } catch (error) {
      onError(error)
    }
  }
  async function uploadNow(event: React.FormEvent) {
    event.preventDefault()
    if (!doc || !project || !ids.length) return
    setWorking(true)
    try {
      await bridge.request('upload', {
        documentId: doc.documentId,
        pageId: doc.pageId,
        boardIds: ids,
        projectId,
        ...(design ? { designId: design.id } : {}),
        name: design ? fileStem(doc.documentName) : name.trim(),
        note,
      })
    } catch (error) {
      onError(error)
    } finally {
      setWorking(false)
    }
  }
  const matches = (value: string) =>
    value.toLocaleLowerCase().includes(search.toLocaleLowerCase())
  return (
    <main className="upload-page">
      <form onSubmit={uploadNow}>
        <div className="section-heading">
          <div>
            <span className="section-label">上传画板</span>
            <span className="count-pill">{ids.length}</span>
          </div>
          <button
            type="button"
            className="text-button small"
            disabled={busy}
            onClick={() =>
              void bridge
                .request('boards', {})
                .then((document) => onState({ document }))
                .catch(onError)
            }
          >
            <Icon name="refresh" size={14} />
            刷新
          </button>
        </div>
        <div className="document-caption">
          {doc ? doc.documentName : '请先打开 Sketch 文档'}
        </div>
        <div
          className={
            'board-area ' + (!doc?.boards.length ? 'empty-board-area' : '')
          }
        >
          {!doc?.boards.length ? (
            <div className="empty-state">
              <Icon name="empty" size={58} />
              <strong>未找到画板</strong>
              <span>打开文档，在当前页面选择画板</span>
            </div>
          ) : (
            <div className="board-grid">
              {doc.boards.map((board) => (
                <button
                  key={board.id}
                  type="button"
                  className={
                    'board-card ' + (ids.includes(board.id) ? 'selected' : '')
                  }
                  disabled={busy}
                  aria-pressed={ids.includes(board.id)}
                  onClick={() =>
                    void select(
                      ids.includes(board.id)
                        ? ids.filter((id) => id !== board.id)
                        : [...ids, board.id],
                    )
                  }
                >
                  <div className="board-image">
                    {board.thumbnail ? (
                      <img src={board.thumbnail} alt={board.name} />
                    ) : (
                      <div className="board-fallback">
                        <Icon name="layers" size={26} />
                      </div>
                    )}
                    <span className="board-check">
                      {ids.includes(board.id) && (
                        <Icon name="check" size={11} />
                      )}
                    </span>
                  </div>
                  <span className="board-name" title={board.name}>
                    {board.name}
                  </span>
                  <span className="board-size">
                    {Math.round(board.width)} × {Math.round(board.height)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="selection-modes">
          <label>
            <input
              type="radio"
              name="mode"
              checked={mode === 'all'}
              disabled={busy}
              onChange={() => setMode('all')}
            />
            该页全部画板
          </label>
          <label>
            <input
              type="radio"
              name="mode"
              checked={mode === 'selected'}
              disabled={busy}
              onChange={() => setMode('selected')}
            />
            选中画板 <span>({doc?.selectedIds.length || 0})</span>
          </label>
        </div>
        <div className="target-fields">
          <button
            type="button"
            className="choice-row"
            disabled={busy}
            onClick={() => {
              setPicker('project')
              setSearch('')
            }}
          >
            <span className="choice-label">
              项目
              <span className="required-dot" />
            </span>
            <span className={'choice-value ' + (!project ? 'placeholder' : '')}>
              {project?.name || '请选择上传项目'}
            </span>
            <Icon name="chevron" size={17} />
          </button>
          <button
            type="button"
            className="choice-row"
            disabled={busy || !project}
            onClick={() => {
              setPicker('design')
              setSearch('')
            }}
          >
            <span className="choice-label">设计稿</span>
            <span className={'choice-value ' + (!design ? 'placeholder' : '')}>
              {design?.name || '不选择，将新增设计稿'}
            </span>
            <Icon name="chevron" size={17} />
          </button>
        </div>
        {design ? (
          <p className="update-hint">
            <Icon name="layers" size={15} />
            按画板 ID 合并：相同画板替换，旧画板保留，新画板新增。历史版本保留。
          </p>
        ) : (
          <label className="field compact">
            设计稿名称
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              required
              disabled={busy}
              placeholder="为本次设计稿命名"
              pattern={'[^/\\]+'}
            />
          </label>
        )}
        <label className="field compact">
          版本备注<span className="optional">选填</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={2}
            disabled={busy}
            placeholder="这次设计有哪些变化？"
          />
        </label>
        {upload.stage !== 'idle' && (
          <div className={'task-status ' + upload.stage} role="status">
            <div className="task-heading">
              <span>{upload.message}</span>
              <strong>{Math.round(upload.progress)}%</strong>
            </div>
            <div className="progress-track">
              <div
                style={{
                  width: Math.max(0, Math.min(100, upload.progress)) + '%',
                }}
              />
            </div>
            {upload.error && <p>{upload.error}</p>}
            <div className="task-actions">
              {isActive(upload.stage) && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() =>
                    void bridge.request('cancel', {}).catch(onError)
                  }
                >
                  {upload.stage === 'parsing' || upload.stage === 'merging'
                    ? '停止查看'
                    : '取消上传'}
                </button>
              )}
              {['failed', 'cancelled'].includes(upload.stage) && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    void bridge.request('track', {}).catch(onError)
                  }
                >
                  刷新任务状态
                </button>
              )}
            </div>
          </div>
        )}
        <button
          className="primary upload-button"
          disabled={
            busy || !project || !ids.length || (!design && !name.trim())
          }
        >
          {busy ? (
            <>
              <span className="spinner" />
              处理中…
            </>
          ) : (
            <>
              <Icon name="upload" size={18} />
              {design ? '上传新版本' : '上传并新增'}
            </>
          )}
        </button>
        <p className="upload-caption">
          {ids.length ? ids.length + ' 个画板 · ' : ''}独立 Sketch 文件 ·
          分片上传
        </p>
      </form>
      {picker && (
        <div className="modal-backdrop">
          <section
            className="modal picker"
            role="dialog"
            aria-modal="true"
            aria-labelledby="picker-title"
          >
            <div className="modal-heading">
              <h2 id="picker-title">
                {picker === 'createProject'
                  ? '新增项目'
                  : picker === 'project'
                    ? '选择项目'
                    : '选择已有设计稿'}
              </h2>
              <button
                className="icon-button"
                disabled={working}
                onClick={() => setPicker(null)}
                aria-label="关闭选择"
              >
                ×
              </button>
            </div>
            {picker === 'createProject' ? (
              <CreateProjectForm
                initialName={search.trim()}
                onCancel={() => setPicker('project')}
                onCreate={async (input) => {
                  setWorking(true)
                  try {
                    const result = await bridge.request('createProject', input)
                    onState({ snapshot: result.snapshot })
                    setProjectId(result.projectId)
                    setDesignId('')
                    setSearch('')
                    setPicker(null)
                  } finally {
                    setWorking(false)
                  }
                }}
              />
            ) : (
              <>
                <input
                  autoFocus
                  className="search-input"
                  placeholder={
                    picker === 'project'
                      ? '搜索可编辑的项目'
                      : '搜索当前项目的设计稿'
                  }
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <div className="picker-options">
                  {picker === 'project' && (
                    <button
                      className="picker-option new-project"
                      disabled={working}
                      onClick={() => setPicker('createProject')}
                    >
                      <span>＋ 新增项目</span>
                    </button>
                  )}
                  {picker === 'design' && (
                    <button
                      className="picker-option new-design"
                      onClick={() => {
                        setDesignId('')
                        setPicker(null)
                      }}
                    >
                      <span>＋ 新增设计稿</span>
                      {!designId && <Icon name="check" size={17} />}
                    </button>
                  )}
                  {(picker === 'project' ? projects : designs)
                    .filter((item) => matches(item.name))
                    .map((item) => (
                      <button
                        key={item.id}
                        className="picker-option"
                        onClick={() => {
                          if (picker === 'project') {
                            setProjectId(item.id)
                            setDesignId('')
                          } else setDesignId(item.id)
                          setPicker(null)
                        }}
                      >
                        <span>{item.name}</span>
                        {item.id ===
                          (picker === 'project' ? projectId : designId) && (
                          <Icon name="check" size={17} />
                        )}
                      </button>
                    ))}
                  {!(picker === 'project' ? projects : designs).filter((item) =>
                    matches(item.name),
                  ).length && (
                    <p className="muted picker-empty">
                      {picker === 'project'
                        ? search
                          ? '未找到匹配的项目，可新增项目。'
                          : '暂无可编辑项目，可新增项目或确认成员权限。'
                        : '暂无设计稿，可直接新增。'}
                    </p>
                  )}
                </div>
                <button
                  className="text-button small"
                  disabled={working}
                  onClick={async () => {
                    setWorking(true)
                    try {
                      const snapshot = await bridge.request('refresh', {})
                      onState({ snapshot })
                    } catch (error) {
                      onError(error)
                    } finally {
                      setWorking(false)
                    }
                  }}
                >
                  <Icon name="refresh" size={14} />
                  刷新列表
                </button>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  )
}
