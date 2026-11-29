import { useEffect, useState, type FormEvent } from 'react'
import { loginEmailSchema } from '../../../contracts/bridge'
import type { Snapshot, User } from '../../../contracts/model'
import { bridge } from '../../shared/bridge-client'
import { Icon } from '../../shared/Icon'

export function LoginPage({
  onLogin,
  onError,
  onClearError,
}: {
  onLogin(result: { user: User; snapshot: Snapshot }): void
  onError(error: unknown): void
  onClearError(): void
}) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [pending, setPending] = useState<'code' | 'login' | null>(null)
  const [sent, setSent] = useState<{ email: string; until: number }>()
  const [now, setNow] = useState(0)
  const address = loginEmailSchema.safeParse(email)
  const sentToAddress = address.success && address.data === sent?.email
  const seconds = sentToAddress
    ? Math.max(0, Math.ceil((sent.until - now) / 1000))
    : 0

  useEffect(() => {
    if (!seconds) return
    const timer = window.setTimeout(() => setNow(Date.now()), 1000)
    return () => window.clearTimeout(timer)
  }, [now, seconds])

  async function sendCode() {
    if (!address.success || pending || seconds) return
    setPending('code')
    onClearError()
    try {
      await bridge.request('requestLoginCode', { email: address.data })
      const sentAt = Date.now()
      setNow(sentAt)
      setSent({ email: address.data, until: sentAt + 60_000 })
    } catch (error) {
      onError(error)
    } finally {
      setPending(null)
    }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!address.success || !/^\d{6}$/.test(code) || pending) return
    setPending('login')
    onClearError()
    try {
      onLogin(await bridge.request('login', { email: address.data, code }))
      setCode('')
    } catch (error) {
      onError(error)
    } finally {
      setPending(null)
    }
  }

  return (
    <main className="login-page">
      <div className="welcome-icon">
        <Icon name="user" size={25} />
      </div>
      <h2>登录工作空间</h2>
      <p className="muted">使用已开通的邮箱账号登录。</p>
      <form className="login-form" onSubmit={(event) => void signIn(event)}>
        <label className="field">
          邮箱
          <input
            type="email"
            value={email}
            autoComplete="email"
            maxLength={254}
            required
            disabled={!!pending}
            onChange={(event) => {
              setEmail(event.target.value)
              setCode('')
            }}
          />
        </label>
        <div className="login-code-row">
          <label className="field">
            验证码
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              maxLength={6}
              pattern="[0-9]{6}"
              required
              disabled={!!pending}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, ''))
              }
            />
          </label>
          <button
            type="button"
            className="secondary"
            disabled={!address.success || !!pending || seconds > 0}
            onClick={() => void sendCode()}
          >
            {pending === 'code'
              ? '发送中…'
              : seconds
                ? `${seconds} 秒后重发`
                : '发送验证码'}
          </button>
        </div>
        <button
          type="submit"
          className="primary"
          disabled={!address.success || code.length !== 6 || !!pending}
        >
          {pending === 'login' ? '登录中…' : '登录'}
        </button>
        <p className="muted login-feedback" role="status">
          {sentToAddress && '验证码请求已提交，请检查邮箱。'}
        </p>
      </form>
    </main>
  )
}
