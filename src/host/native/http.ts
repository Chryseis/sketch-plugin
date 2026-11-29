import MochaDelegate from 'mocha-js-delegate'
import {
  ApiError,
  validSessionCookie,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
} from '../api/sketch-client'
import { writeMultipart } from './files'
import { CancelledError } from '../../core/upload/rules'
import { nativeNetworkError } from './network-error'
interface PendingRequest {
  input: HttpRequest
  data: any
  resolve(response: HttpResponse): void
  reject(error: Error): void
  unsubscribe(): void
  failure?: Error
}
export class NativeHttpTransport implements HttpTransport {
  private session: any
  private delegate: any
  private pending = new Map<number, PendingRequest>()
  constructor() {
    // JavaScript functions cannot be copied as Obj-C completion blocks in Sketch.
    // A native delegate on the main queue keeps all callbacks in the JS context.
    const Delegate = new MochaDelegate({
      utils: null,
      'URLSession:task:willPerformHTTPRedirection:newRequest:completionHandler:':
        function (this: any, _session: any, task: any, response: any) {
          this.utils.onRedirect(task, response)
        },
      'URLSession:dataTask:didReceiveData:': function (
        this: any,
        _session: any,
        task: any,
        data: any,
      ) {
        this.utils.onData(task, data)
      },
      'URLSession:task:didCompleteWithError:': function (
        this: any,
        _session: any,
        task: any,
        error: any,
      ) {
        this.utils.onComplete(task, error)
      },
    })
    this.delegate = Delegate.new({
      utils: {
        onRedirect: (task: any, response: any) =>
          this.rejectRedirect(task, response),
        onData: (task: any, data: any) => this.receive(task, data),
        onComplete: (task: any, error: any) => this.finish(task, error),
      },
    })
    const config = NSURLSessionConfiguration.ephemeralSessionConfiguration()
    config.setHTTPShouldSetCookies(false)
    config.setHTTPCookieStorage(null)
    config.setTimeoutIntervalForRequest(60)
    config.setTimeoutIntervalForResource(180)
    this.session = NSURLSession.sessionWithConfiguration_delegate_delegateQueue(
      config,
      this.delegate,
      NSOperationQueue.mainQueue(),
    )
  }
  close() {
    this.session.invalidateAndCancel()
  }
  private rejectRedirect(task: any, response: any) {
    const pending = this.pending.get(Number(task.taskIdentifier()))
    if (!pending) return
    // CocoaScript cannot invoke NSURLSession's native redirect completion block.
    pending.failure = new ApiError(
      'API 地址返回重定向，请检查配置',
      Number(response.statusCode()),
    )
    task.cancel()
  }
  private receive(task: any, data: any) {
    const pending = this.pending.get(Number(task.taskIdentifier()))
    if (!pending) return
    if (
      Number(pending.data.length()) + Number(data.length()) >
      32 * 1024 * 1024
    ) {
      pending.failure = new ApiError('服务端响应超过 32 MiB，无法读取', 413)
      task.cancel()
      return
    }
    pending.data.appendData(data)
  }
  private finish(task: any, error: any) {
    const id = Number(task.taskIdentifier()),
      pending = this.pending.get(id)
    if (!pending) return
    this.pending.delete(id)
    pending.unsubscribe()
    try {
      if (pending.input.cancellation?.cancelled) throw new CancelledError()
      if (pending.failure) throw pending.failure
      const response = task.response()
      if (error || !response) throw nativeNetworkError(error)
      const text = String(
        NSString.alloc().initWithData_encoding(
          pending.data,
          NSUTF8StringEncoding,
        ),
      )
      let body: unknown
      try {
        body = JSON.parse(text)
      } catch {
        body = null
      }
      const status = Number(response.statusCode())
      pending.resolve({
        status,
        body,
        ...(pending.input.captureSession && status === 200
          ? {
              sessionCookie: this.readSessionCookie(
                response,
                pending.input.url,
              ),
            }
          : {}),
      })
    } catch (error) {
      pending.reject(
        error instanceof Error ? error : new ApiError('读取服务端响应失败', 0),
      )
    }
  }
  private readSessionCookie(response: any, url: string): string | undefined {
    const cookies = NSHTTPCookie.cookiesWithResponseHeaderFields_forURL(
      response.allHeaderFields(),
      NSURL.URLWithString(url),
    )
    for (let index = 0; index < Number(cookies.count()); index++) {
      const cookie = cookies.objectAtIndex(index)
      const candidate = String(cookie.name()) + '=' + String(cookie.value())
      if (validSessionCookie(candidate, url) && String(cookie.path()) === '/')
        return candidate
    }
  }
  async send(input: HttpRequest): Promise<HttpResponse> {
    input.cancellation?.check()
    const request = NSMutableURLRequest.requestWithURL(
      NSURL.URLWithString(input.url),
    )
    request.setHTTPMethod(input.method)
    const headers = { ...input.headers }
    let multipart: ReturnType<typeof writeMultipart> | undefined
    if (input.multipart) {
      multipart = writeMultipart(input.multipart.path, input.multipart.name)
      headers['Content-Type'] =
        'multipart/form-data; boundary=' + multipart.boundary
    } else if (input.json !== undefined) {
      headers['Content-Type'] = 'application/json'
      request.setHTTPBody(
        NSString.stringWithString(JSON.stringify(input.json)).dataUsingEncoding(
          NSUTF8StringEncoding,
        ),
      )
    }
    Object.keys(headers).forEach((key) =>
      request.setValue_forHTTPHeaderField(headers[key], key),
    )
    try {
      return await new Promise<HttpResponse>((resolve, reject) => {
        const task = multipart
          ? this.session.uploadTaskWithRequest_fromFile(
              request,
              NSURL.fileURLWithPath(multipart.path),
            )
          : this.session.dataTaskWithRequest(request)
        const pending: PendingRequest = {
          input,
          data: NSMutableData.data(),
          resolve,
          reject,
          unsubscribe: () => {},
        }
        this.pending.set(Number(task.taskIdentifier()), pending)
        pending.unsubscribe =
          input.cancellation?.subscribe(() => task.cancel()) || (() => {})
        task.resume()
      })
    } finally {
      multipart?.cleanup()
    }
  }
}
