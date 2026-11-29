import { useState } from 'react'
import { Icon } from '../../shared/Icon'

export function UploadResultPage({
  onContinue,
  onView,
  onError,
}: {
  onContinue(): Promise<unknown>
  onView(): Promise<unknown>
  onError(error: unknown): void
}) {
  const [working, setWorking] = useState(false)
  async function run(action: () => Promise<unknown>) {
    if (working) return
    setWorking(true)
    try {
      await action()
    } catch (error) {
      onError(error)
    } finally {
      setWorking(false)
    }
  }
  return (
    <main className="upload-result-page" aria-labelledby="upload-result-title">
      <div className="upload-result-icon">
        <Icon name="check" size={40} />
      </div>
      <h2 id="upload-result-title" role="status">
        上传成功
      </h2>
      <p>设计稿已上传并解析完成，可以前往网站查看。</p>
      <div className="upload-result-actions">
        <button
          type="button"
          className="secondary"
          disabled={working}
          onClick={() => void run(onContinue)}
        >
          继续上传
        </button>
        <button
          type="button"
          className="primary"
          disabled={working}
          onClick={() => void run(onView)}
        >
          查看上传文件
        </button>
      </div>
    </main>
  )
}
