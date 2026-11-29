import {
  requestSchema,
  type BridgeMessage,
  type BridgeRequest,
} from '../../contracts/bridge'
export class BridgeDispatcher {
  constructor(
    private readonly execute: (request: BridgeRequest) => Promise<unknown>,
    private readonly send: (message: BridgeMessage) => void,
  ) {}
  async dispatch(value: unknown) {
    let raw: unknown = value
    if (typeof raw === 'string') {
      if (raw.length > 1024 * 1024) return
      try {
        raw = JSON.parse(raw)
      } catch {
        return
      }
    }
    const parsed = requestSchema.safeParse(raw)
    if (!parsed.success) {
      const id =
        raw && typeof raw === 'object' && 'id' in raw
          ? String(raw.id).slice(0, 100)
          : ''
      if (id)
        this.send({
          kind: 'response',
          id,
          ok: false,
          error: {
            message: '请求参数不正确，请检查输入',
            code: 'INVALID_REQUEST',
          },
        })
      return
    }
    try {
      const result = await this.execute(parsed.data)
      this.send({ kind: 'response', id: parsed.data.id, ok: true, result })
    } catch (error) {
      this.send({
        kind: 'response',
        id: parsed.data.id,
        ok: false,
        error: {
          message: error instanceof Error ? error.message : '操作失败',
          code: 'COMMAND_FAILED',
        },
      })
    }
  }
}
