import type { Snapshot, User } from '../../contracts/model'
import type { Cancellation } from '../../core/upload/rules'
import { ApiError } from '../api/sketch-client'

export interface SessionStore {
  read(baseUrl: string): string | null
  write(baseUrl: string, cookie: string): void
  remove(baseUrl: string): void
}
interface SessionApi {
  readonly baseUrl: string
  loginWithCookie(
    cookie: string,
    cancellation: Cancellation,
  ): Promise<{ user: User; snapshot: Snapshot }>
  logout(): Promise<void>
}

export class SavedSession {
  constructor(
    private readonly api: SessionApi,
    private readonly store: SessionStore,
  ) {}

  async restore(cancellation: Cancellation) {
    cancellation.check()
    const cookie = this.store.read(this.api.baseUrl)
    if (!cookie) return null
    try {
      const result = await this.api.loginWithCookie(cookie, cancellation)
      cancellation.check()
      return result
    } catch (error) {
      cancellation.check()
      if (
        error instanceof ApiError &&
        (error.code === 401 || error.code === 403)
      ) {
        this.forget()
        return null
      }
      throw error
    }
  }

  async login(cookie: string, cancellation: Cancellation) {
    cancellation.check()
    // Remove the previous identity before accepting or saving another one.
    this.forget()
    const result = await this.api.loginWithCookie(cookie, cancellation)
    cancellation.check()
    let remembered = true
    try {
      this.store.write(this.api.baseUrl, cookie)
    } catch {
      remembered = false
    }
    return { ...result, remembered }
  }

  forget() {
    this.store.remove(this.api.baseUrl)
  }

  async logout() {
    // Forget locally even if the server is temporarily unreachable.
    this.forget()
    await this.api.logout().catch(() => undefined)
  }
}
