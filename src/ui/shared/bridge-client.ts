import type { BridgeMessage, CommandMap } from '../../contracts/bridge'
import type { AppState } from '../../contracts/model'
interface NativeWindow {
  __sketchReceive?: (message: BridgeMessage) => void
  postMessage(channel: string, data: string): void
}
class BridgeClient {
  private count = 0
  private listeners = new Set<(state: AppState) => void>()
  private pending = new Map<
    string,
    {
      resolve(value: unknown): void
      reject(error: Error): void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  constructor() {
    ;(window as unknown as NativeWindow).__sketchReceive = (message) =>
      this.receive(message)
  }
  private receive(message: BridgeMessage) {
    if (message.kind === 'state') {
      for (const listener of this.listeners) listener(message.state)
      return
    }
    const pending = this.pending.get(message.id)
    if (!pending) return
    clearTimeout(pending.timer)
    this.pending.delete(message.id)
    if (message.ok) pending.resolve(message.result)
    else pending.reject(new Error(message.error.message))
  }
  subscribe(listener: (state: AppState) => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  async request<C extends keyof CommandMap>(
    command: C,
    payload: CommandMap[C]['input'],
  ): Promise<CommandMap[C]['output']> {
    if (import.meta.env.DEV) {
      const { previewRequest } = await import('./preview')
      const result = await previewRequest(command, payload)
      return result as CommandMap[C]['output']
    }
    return new Promise((resolve, reject) => {
      const id = Date.now() + '-' + ++this.count
      const timer = setTimeout(
        () => {
          this.pending.delete(id)
          reject(new Error('插件连接超时，请关闭并重新打开上传面板'))
        },
        command === 'login' ? 195000 : 70000,
      )
      this.pending.set(id, {
        resolve: (value) => resolve(value as CommandMap[C]['output']),
        reject,
        timer,
      })
      try {
        ;(window as unknown as NativeWindow).postMessage(
          'sketchBridge',
          JSON.stringify({ id, command, payload }),
        )
      } catch {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(new Error('请从 Sketch 的插件菜单打开本面板'))
      }
    })
  }
}
export const bridge = new BridgeClient()
