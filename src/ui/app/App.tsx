import { useCallback, useEffect, useState } from 'react'
import type { AppState } from '../../contracts/model'
import { bridge } from '../shared/bridge-client'
import { Icon } from '../shared/Icon'
import { LoginPage } from '../pages/login/LoginPage'
import { UploadPage } from '../pages/upload/UploadPage'
import { UploadResultPage } from '../pages/upload/UploadResultPage'
import './styles.css'
export function App() {
  const [state, setState] = useState<AppState | null>(null),
    [error, setError] = useState('')
  const reportError = useCallback(
    (error: unknown) =>
      setError(error instanceof Error ? error.message : '操作失败'),
    [],
  )
  useEffect(() => {
    const unsubscribe = bridge.subscribe((next) => setState({ ...next }))
    bridge
      .request('bootstrap', {})
      .then((next) => {
        setState(next)
      })
      .catch(reportError)
    const refreshSelection = () => {
      void bridge
        .request('bootstrap', {})
        .then((next) => setState({ ...next }))
        .catch(reportError)
    }
    window.addEventListener('sketch-selection-changed', refreshSelection)
    return () => {
      unsubscribe()
      window.removeEventListener('sketch-selection-changed', refreshSelection)
    }
  }, [reportError])
  return (
    <div className="plugin-shell">
      <header className="hero">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="layers" size={23} />
          </span>
          <span>
            Sketch
            <span className="brand-divider" />
            设计协作
          </span>
        </div>
        <div className="hero-line">
          <div>
            <span className="eyebrow">SKETCH UPLOADER</span>
            <h1>
              {state?.user ? '让设计，向前一步。' : '设计交付，从这里开始。'}
            </h1>
          </div>
          {state?.user && (
            <span className="avatar" title={state.user.name}>
              {state.user.name.slice(0, 1).toUpperCase()}
            </span>
          )}
        </div>
      </header>
      {error && (
        <div className="notice error" role="alert">
          <span>{error}</span>
          <button
            className="icon-button"
            onClick={() => setError('')}
            aria-label="关闭提示"
          >
            ×
          </button>
        </div>
      )}
      {state?.sessionNotice && (
        <div className="notice error" role="alert">
          <span>{state.sessionNotice}</span>
          {!state.user && !state.restoringSession && (
            <button
              className="text-button"
              onClick={() =>
                void bridge
                  .request('restoreSession', {})
                  .then(setState)
                  .catch(reportError)
              }
            >
              重试恢复
            </button>
          )}
        </div>
      )}
      {!state || state.restoringSession ? (
        <main className="loading">
          <span className="spinner" />
          {state?.restoringSession ? '正在恢复登录…' : '正在连接 Sketch…'}
        </main>
      ) : state.user && state.upload.stage === 'succeeded' ? (
        <UploadResultPage
          onContinue={() =>
            bridge.request('continueUpload', {}).then((next) => {
              setState(next)
              setError('')
            })
          }
          onView={() => bridge.request('openUploadResult', {})}
          onError={reportError}
        />
      ) : state.user ? (
        <UploadPage
          state={state}
          onState={(patch) =>
            setState((current) =>
              current ? { ...current, ...patch } : current,
            )
          }
          onError={reportError}
        />
      ) : (
        <LoginPage
          onClearError={() => setError('')}
          onLogin={(result) => {
            setState((current) =>
              current ? { ...current, ...result } : current,
            )
            setError('')
          }}
          onError={reportError}
        />
      )}
      {state?.serviceUrl && (
        <div className="service-environment">服务环境：{state.serviceUrl}</div>
      )}
      <footer className="footer">
        {state?.user && (
          <button
            className="text-button"
            onClick={() =>
              void bridge
                .request('logout', {})
                .then((next) => {
                  setState(next)
                  setError('')
                })
                .catch(reportError)
            }
          >
            退出登录
          </button>
        )}
        <span>
          {state?.user ? state.user.name : '安全连接 · 会话登录'}
          <span className="footer-dot" />v{__SKETCH_PLUGIN_VERSION__}
        </span>
      </footer>
    </div>
  )
}
