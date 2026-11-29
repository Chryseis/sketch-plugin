import { z } from 'zod'
import { createProjectSchema } from '../../contracts/bridge'
import type {
  ParseTask,
  Snapshot,
  UploadInput,
  UploadSession,
} from '../../contracts/model'
import type { Cancellation } from '../../core/upload/rules'
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}
export interface HttpRequest {
  url: string
  method: string
  headers: Record<string, string>
  json?: unknown
  multipart?: { path: string; name: string }
  cancellation?: Cancellation
  captureSession?: boolean
}
export interface HttpResponse {
  status: number
  body: unknown
  sessionCookie?: string
}
export interface HttpTransport {
  send(request: HttpRequest): Promise<HttpResponse>
}
export function normalizeBaseUrl(value: string): string {
  const url = value.trim().replace(/\/+$/, '')
  if (
    !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s?#@]*)?$/i.test(url) &&
    !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/[^\s?#@]*)?$/i.test(url)
  )
    throw new Error('服务地址需要使用 HTTPS，HTTP 仅支持本机')
  return url
}
const userSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email().optional(),
  active: z.boolean(),
})
const snapshotSchema = z.object({
  projects: z.array(
    z.object({ id: z.string(), name: z.string(), archived: z.boolean() }),
  ),
  members: z.array(
    z.object({
      projectId: z.string(),
      userId: z.string(),
      role: z.enum(['owner', 'editor', 'viewer']),
    }),
  ),
  designs: z.array(
    z.object({
      id: z.string(),
      projectId: z.string(),
      name: z.string(),
      currentVersionId: z
        .string()
        .nullish()
        .transform((value) => value ?? undefined),
    }),
  ),
})
const taskSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  designId: z.string(),
  versionId: z.string(),
  status: z.enum(['queued', 'processing', 'succeeded', 'failed']),
  stage: z.string(),
  progress: z.number(),
  error: z.string().optional(),
})
const acceptedResponse = z.object({ accepted: z.literal(true) })
const loginResponse = z.object({ authenticated: z.literal(true) })
const errorResponse = z.object({ message: z.string().min(1).max(500) })
const projectResponse = z.object({ id: z.string().uuid() })
const uploadResponse = z.object({
  uploadId: z.string().uuid(),
  chunkSize: z.number().int().positive(),
  chunkCount: z.number().int().positive(),
})
const partResponse = z.object({
  index: z.number().int().nonnegative(),
  size: z.number().int().positive(),
})

export function validSessionCookie(
  cookie: string | undefined,
  baseUrl: string,
): cookie is string {
  if (!cookie || !/^(?:__Host-)?sketch_session=[A-Za-z0-9_-]{43}$/.test(cookie))
    return false
  return !cookie.startsWith('__Host-') || baseUrl.startsWith('https://')
}

function readResponse<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  body: unknown,
) {
  const parsed = schema.safeParse(body)
  if (!parsed.success)
    throw new ApiError('服务端响应格式不正确，请检查 API 服务地址', 502)
  return parsed.data
}

export class SketchApiClient {
  private sessionCookie = ''
  readonly baseUrl: string
  constructor(
    baseUrl: string,
    private readonly transport: HttpTransport,
    private readonly onUnauthorized: () => void = () => {},
  ) {
    this.baseUrl = normalizeBaseUrl(baseUrl)
  }
  get authenticated() {
    return !!this.sessionCookie
  }
  clear() {
    this.sessionCookie = ''
  }
  private async request(
    method: string,
    path: string,
    options: Omit<HttpRequest, 'url' | 'method' | 'headers'> = {},
  ) {
    const { cancellation } = options
    cancellation?.check()
    const headers: Record<string, string> = { Accept: 'application/json' }
    const session = this.sessionCookie
    if (session) headers.Cookie = session
    if (!['GET', 'HEAD'].includes(method)) headers['X-Sketch-Request'] = '1'
    let response: HttpResponse
    try {
      response = await this.transport.send({
        url: this.baseUrl + path,
        method,
        headers,
        ...options,
      })
    } catch (error) {
      cancellation?.check()
      if (error instanceof ApiError) throw error
      throw new ApiError('网络连接失败，请检查服务地址或网络', 0)
    }
    cancellation?.check()
    const { status, body } = response
    if (status < 200 || status >= 300) {
      if (session && this.sessionCookie === session && status === 401) {
        this.clear()
        this.onUnauthorized()
      }
      const message = errorResponse.safeParse(body)
      throw new ApiError(
        message.success ? message.data.message : '请求失败（' + status + '）',
        status,
      )
    }
    return response
  }
  private async json<T>(
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    method: string,
    path: string,
    options?: Omit<HttpRequest, 'url' | 'method' | 'headers'>,
  ): Promise<T> {
    const response = await this.request(method, path, options)
    return readResponse(schema, response.body)
  }
  async requestLoginCode(email: string, cancellation: Cancellation) {
    await this.json(acceptedResponse, 'POST', '/auth/code', {
      json: { email },
      cancellation,
    })
  }
  async exchangeLoginCode(
    email: string,
    code: string,
    cancellation: Cancellation,
  ) {
    const response = await this.request('POST', '/auth/login', {
      json: { email, code },
      cancellation,
      captureSession: true,
    })
    readResponse(loginResponse, response.body)
    if (!validSessionCookie(response.sessionCookie, this.baseUrl))
      throw new ApiError('登录响应缺少有效会话，请检查服务地址', 502)
    return response.sessionCookie
  }
  async loginWithCookie(cookie: string, cancellation: Cancellation) {
    this.clear()
    try {
      cancellation.check()
      if (!validSessionCookie(cookie, this.baseUrl))
        throw new ApiError('登录会话已失效，请重新登录', 401)
      this.sessionCookie = cookie
      return await this.loadSession(cancellation)
    } catch (error) {
      this.clear()
      throw error
    }
  }
  private async loadSession(cancellation?: Cancellation) {
    const user = await this.json(userSchema, 'GET', '/sketch/me', {
      cancellation,
    })
    cancellation?.check()
    if (!user.active) throw new ApiError('账号已停用', 403)
    const snapshot = await this.snapshot(cancellation)
    cancellation?.check()
    return { user, snapshot }
  }
  async snapshot(cancellation?: Cancellation): Promise<Snapshot> {
    return this.json(snapshotSchema, 'GET', '/sketch/snapshot', {
      cancellation,
    })
  }
  async createProject(
    input: z.infer<typeof createProjectSchema>,
    cancellation: Cancellation,
  ): Promise<{ id: string }> {
    const json = createProjectSchema.parse(input)
    cancellation.check()
    return this.json(projectResponse, 'POST', '/sketch/projects', {
      json,
      cancellation,
    })
  }
  async logout() {
    try {
      await this.request('POST', '/auth/logout')
    } finally {
      this.clear()
    }
  }
  async initialize(
    input: UploadInput,
    size: number,
    cancellation: Cancellation,
  ): Promise<UploadSession> {
    const prefix = '/sketch/projects/' + input.projectId
    const path = input.designId
      ? prefix + '/designs/' + input.designId + '/versions/uploads'
      : prefix + '/designs/uploads'
    return this.json(uploadResponse, 'POST', path, {
      json: {
        fileName: input.name + '.sketch',
        size,
        note: input.note,
        ...(input.designId ? { updateMode: 'merge' } : {}),
      },
      cancellation,
    })
  }
  async part(
    projectId: string,
    uploadId: string,
    index: number,
    path: string,
    cancellation: Cancellation,
  ) {
    return this.json(
      partResponse,
      'PUT',
      '/sketch/projects/' +
        projectId +
        '/uploads/' +
        uploadId +
        '/chunks/' +
        index,
      { multipart: { path, name: 'chunk.bin' }, cancellation },
    )
  }
  async complete(
    projectId: string,
    uploadId: string,
    cancellation: Cancellation,
  ): Promise<ParseTask> {
    return this.json(
      taskSchema,
      'POST',
      '/sketch/projects/' + projectId + '/uploads/' + uploadId + '/complete',
      { cancellation },
    )
  }
  async cancel(projectId: string, uploadId: string) {
    return this.request(
      'DELETE',
      '/sketch/projects/' + projectId + '/uploads/' + uploadId,
    )
  }
  async task(id: string, cancellation: Cancellation): Promise<ParseTask> {
    return this.json(taskSchema, 'GET', '/sketch/uploads/' + id, {
      cancellation,
    })
  }
}
