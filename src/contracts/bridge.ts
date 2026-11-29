import { z } from 'zod'
import type {
  AppState,
  BoardSnapshot,
  Snapshot,
  UploadInput,
  UploadState,
  User,
} from './model'
const empty = z.object({}).strict()
const uuid = z.string().uuid()
export const createProjectSchema = z
  .object({
    name: z.string().trim().min(1, '请输入项目名称').max(80),
    description: z.string().trim().max(500).optional(),
  })
  .strict()
export const loginEmailSchema = z.string().trim().toLowerCase().max(254).email()
const requestLoginCodeSchema = z.object({ email: loginEmailSchema }).strict()
const loginSchema = requestLoginCodeSchema
  .extend({ code: z.string().regex(/^\d{6}$/) })
  .strict()
export const requestSchema = z.discriminatedUnion('command', [
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('bootstrap'),
    payload: empty,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('restoreSession'),
    payload: empty,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('requestLoginCode'),
    payload: requestLoginCodeSchema,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('login'),
    payload: loginSchema,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('logout'),
    payload: empty,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('boards'),
    payload: empty,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('select'),
    payload: z
      .object({
        documentId: z.string(),
        pageId: z.string(),
        boardIds: z.array(z.string()).max(2000),
      })
      .strict(),
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('refresh'),
    payload: empty,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('createProject'),
    payload: createProjectSchema,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('upload'),
    payload: z
      .object({
        documentId: z.string().min(1),
        pageId: z.string().min(1),
        boardIds: z.array(z.string().min(1)).min(1).max(2000),
        projectId: uuid,
        designId: uuid.optional(),
        name: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .refine(
            (v) =>
              !v.includes('/') &&
              !v.includes('\\') &&
              Array.from(v).every((c) => c.charCodeAt(0) >= 32),
            '名称不能包含路径分隔符',
          ),
        note: z.string().max(500),
      })
      .strict(),
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('cancel'),
    payload: empty,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('track'),
    payload: empty,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('continueUpload'),
    payload: empty,
  }),
  z.object({
    id: z.string().min(1).max(100),
    command: z.literal('openUploadResult'),
    payload: empty,
  }),
])
export type BridgeRequest = z.infer<typeof requestSchema>
export interface CommandMap {
  bootstrap: { input: Record<string, never>; output: AppState }
  restoreSession: { input: Record<string, never>; output: AppState }
  requestLoginCode: {
    input: z.input<typeof requestLoginCodeSchema>
    output: void
  }
  login: {
    input: z.input<typeof loginSchema>
    output: { user: User; snapshot: Snapshot }
  }
  logout: { input: Record<string, never>; output: AppState }
  boards: { input: Record<string, never>; output: BoardSnapshot | null }
  select: {
    input: { documentId: string; pageId: string; boardIds: string[] }
    output: BoardSnapshot | null
  }
  refresh: { input: Record<string, never>; output: Snapshot }
  createProject: {
    input: z.infer<typeof createProjectSchema>
    output: { projectId: string; snapshot: Snapshot }
  }
  upload: { input: UploadInput; output: UploadState }
  cancel: { input: Record<string, never>; output: UploadState }
  track: { input: Record<string, never>; output: UploadState }
  continueUpload: { input: Record<string, never>; output: AppState }
  openUploadResult: { input: Record<string, never>; output: void }
}
export type BridgeMessage =
  | { kind: 'response'; id: string; ok: true; result: unknown }
  | {
      kind: 'response'
      id: string
      ok: false
      error: { message: string; code: string }
    }
  | { kind: 'state'; state: AppState }
