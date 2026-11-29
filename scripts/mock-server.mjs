import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'

export const projectId = '00000000-0000-4000-8000-000000000001'
export const uploadId = '00000000-0000-4000-8000-000000000003'
export const designId = '00000000-0000-4000-8000-000000000002'
export const fixtureCookie = 'sketch_session=' + 'A'.repeat(43)
export const fixtureCredentials = {
  email: 'member@example.test',
  code: '012345',
}
const chunkSize = 4096

export function createMockServer(verifyUpload = async () => true) {
  const requests = []
  const parts = new Map()
  let size = 0
  let liveSession = false
  let merge = false
  let submitted = false
  const task = {
    id: uploadId,
    projectId,
    designId,
    versionId: '00000000-0000-4000-8000-000000000004',
    status: 'succeeded',
    stage: '完成',
    progress: 100,
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    const send = (status, result) => {
      res.statusCode = status
      res.end(JSON.stringify(result))
    }
    const fail = (status, message) => send(status, { message })
    try {
      const buffers = []
      for await (const part of req) buffers.push(part)
      const body = Buffer.concat(buffers)
      const path = req.url?.slice('/api'.length)
      const method = req.method
      requests.push({ method, path })
      if (!req.url?.startsWith('/api/')) return fail(404, 'missing API prefix')
      if (
        !['GET', 'HEAD'].includes(method) &&
        req.headers['x-sketch-request'] !== '1'
      )
        return fail(403, 'missing request marker')
      if (path === '/probe') return send(200, { ready: true })
      if (path === '/redirect') {
        res.setHeader('Location', '/api/probe')
        return send(307, { message: 'redirect' })
      }
      if (path === '/auth/code' && method === 'POST') {
        const { email } = JSON.parse(body.toString())
        if (email === 'limited@example.test')
          return fail(429, '请稍后再获取验证码')
        if (email !== fixtureCredentials.email)
          return fail(400, 'invalid email')
        return send(202, { accepted: true })
      }
      if (path === '/auth/login' && method === 'POST') {
        const { email, code } = JSON.parse(body.toString())
        if (
          email !== fixtureCredentials.email ||
          code !== fixtureCredentials.code
        )
          return fail(401, '验证码无效或已过期')
        liveSession = true
        res.setHeader('Set-Cookie', [
          'unrelated=ignored; Path=/',
          fixtureCookie + '; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax',
        ])
        return send(200, { authenticated: true })
      }
      if (
        !liveSession ||
        req.headers.cookie !== fixtureCookie ||
        req.headers.authorization
      )
        return fail(401, '请先登录')
      if (path === '/auth/logout' && method === 'POST') {
        liveSession = false
        res.setHeader(
          'Set-Cookie',
          'sketch_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
        )
        return send(200, { authenticated: false })
      }
      if (path === '/sketch/me')
        return send(200, {
          id: '1',
          name: 'Smoke user',
          email: fixtureCredentials.email,
          active: true,
        })
      if (path === '/sketch/snapshot') {
        return send(200, {
          projects: [{ id: projectId, name: '本机验证项目', archived: false }],
          members: [{ projectId, userId: '1', role: 'owner' }],
          designs: [{ id: designId, projectId, name: '本机测试设计稿' }],
          users: [],
          versions: [],
        })
      }
      const project = '/sketch/projects/' + projectId
      if (path === '/sketch/projects' && method === 'POST') {
        const { name } = JSON.parse(body.toString())
        return name === 'Forbidden'
          ? fail(403, '没有创建权限')
          : send(201, { id: projectId })
      }
      if (
        method === 'POST' &&
        [
          project + '/designs/uploads',
          project + '/designs/' + designId + '/versions/uploads',
        ].includes(path)
      ) {
        const input = JSON.parse(body.toString())
        merge = path.endsWith('/versions/uploads')
        if (merge ? input.updateMode !== 'merge' : 'updateMode' in input)
          return fail(400, 'invalid update mode')
        if (
          typeof input.fileName !== 'string' ||
          !input.fileName.endsWith('.sketch')
        )
          return fail(400, 'invalid file name')
        size = input.size
        submitted = false
        parts.clear()
        return send(201, {
          uploadId,
          chunkSize,
          chunkCount: Math.ceil(size / chunkSize),
        })
      }
      const upload = project + '/uploads/' + uploadId
      if (path?.startsWith(upload + '/chunks/') && method === 'PUT') {
        const index = Number(path.slice((upload + '/chunks/').length))
        const boundary =
          req.headers['content-type']?.match(/boundary=([^;]+)/)?.[1]
        const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'))
        const start = headerEnd + 4
        const end = body.indexOf(Buffer.from('\r\n--' + boundary + '--'), start)
        if (
          !boundary ||
          headerEnd < 0 ||
          end < start ||
          !body.subarray(0, start).toString().includes('name="file"')
        )
          return fail(400, 'invalid multipart')
        const file = body.subarray(start, end)
        if (
          !Number.isInteger(index) ||
          index < 0 ||
          index >= Math.ceil(size / chunkSize) ||
          file.length !== Math.min(chunkSize, size - index * chunkSize)
        )
          return fail(400, 'invalid chunk size')
        parts.set(index, Buffer.from(file))
        return send(200, { index, size: file.length })
      }
      if (path === upload + '/complete' && method === 'POST') {
        if (!submitted) {
          const merged = Buffer.concat(
            Array.from(
              { length: Math.ceil(size / chunkSize) },
              (_, index) => parts.get(index) || Buffer.alloc(0),
            ),
          )
          if (
            merged.length !== size ||
            !(await verifyUpload(merged, { merge }))
          )
            return fail(400, 'merged bytes differ')
          submitted = true
        }
        return send(202, {
          ...task,
          status: 'queued',
          stage: '排队中',
          progress: 0,
        })
      }
      if (path === '/sketch/uploads/' + uploadId)
        return submitted ? send(200, task) : fail(404, '上传任务不存在')
      if (path === upload && method === 'DELETE') {
        if (submitted) return fail(409, '上传任务已提交，无法取消')
        parts.clear()
        return send(200, { cancelled: true })
      }
      return fail(404, 'missing')
    } catch {
      if (!res.headersSent) fail(500, 'mock failed')
      else res.destroy()
    }
  })
  return { server, requests, parts }
}
