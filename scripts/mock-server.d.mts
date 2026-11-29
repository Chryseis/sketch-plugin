import type { Buffer } from 'node:buffer'
import type { Server } from 'node:http'

export const projectId: string
export const designId: string
export const uploadId: string
export const fixtureCookie: string
export const fixtureCredentials: { email: string; code: string }
export function createMockServer(
  verifyUpload?: (
    file: Buffer,
    options: { merge: boolean },
  ) => Promise<boolean>,
): {
  server: Server
  requests: { method?: string; path?: string }[]
  parts: Map<number, Buffer>
}
