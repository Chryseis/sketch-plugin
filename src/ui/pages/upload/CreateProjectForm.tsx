import { useRef, useState } from 'react'
import { createProjectSchema } from '../../../contracts/bridge'

export function CreateProjectForm({
  initialName,
  onCreate,
  onCancel,
}: {
  initialName: string
  onCreate(input: { name: string; description?: string }): Promise<void>
  onCancel(): void
}) {
  const [name, setName] = useState(initialName.slice(0, 80))
  const [description, setDescription] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (pending.current) return
    const input = createProjectSchema.safeParse({ name, description })
    if (!input.success) {
      setError(input.error.issues[0].message)
      return
    }
    pending.current = true
    setSubmitting(true)
    setError('')
    try {
      await onCreate(input.data)
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '新增项目失败，请稍后重试',
      )
    } finally {
      pending.current = false
      setSubmitting(false)
    }
  }

  return (
    <form
      className="create-project-form"
      onSubmit={submit}
      aria-busy={submitting}
    >
      <label className="field compact">
        <span>
          项目名称
          <span className="required-dot" />
        </span>
        <input
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={80}
          required
          disabled={submitting}
          placeholder="请输入项目名称"
        />
      </label>
      <label className="field compact">
        项目简介<span className="optional">选填</span>
        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={500}
          rows={3}
          disabled={submitting}
          placeholder="简单介绍这个项目"
        />
      </label>
      {error && (
        <p className="project-create-error" role="alert">
          {error}
        </p>
      )}
      <div className="project-create-actions">
        <button
          type="button"
          className="text-button"
          onClick={onCancel}
          disabled={submitting}
        >
          返回列表
        </button>
        <button className="primary" disabled={submitting || !name.trim()}>
          {submitting && <span className="spinner" />}
          {submitting ? '正在创建…' : '创建并选中'}
        </button>
      </div>
    </form>
  )
}
