import type { FilePort } from '../application/upload-coordinator'
const manager = () => NSFileManager.defaultManager()
export function temporaryDirectory() {
  const path =
    String(NSTemporaryDirectory()) +
    'kit-sketch-' +
    String(NSUUID.UUID().UUIDString())
  if (
    !manager().createDirectoryAtPath_withIntermediateDirectories_attributes_error(
      path,
      true,
      null,
      null,
    )
  )
    throw new Error('无法创建临时目录')
  return path
}
export function writeText(path: string, value: string) {
  const text = NSString.stringWithString(value)
  if (
    !text.writeToFile_atomically_encoding_error(
      path,
      true,
      NSUTF8StringEncoding,
      null,
    )
  )
    throw new Error('无法写入临时文件')
}
export function readText(path: string): string {
  const result = NSString.stringWithContentsOfFile_encoding_error(
    path,
    NSUTF8StringEncoding,
    null,
  )
  if (!result) throw new Error('无法读取文件')
  return String(result)
}
export function sizeOf(path: string): number {
  const attributes = manager().attributesOfItemAtPath_error(path, null)
  if (!attributes) throw new Error('文件不存在')
  return Number(attributes.fileSize())
}
export function remove(path: string) {
  manager().removeItemAtPath_error(path, null)
}
export function runTool(
  executable: string,
  args: string[],
  directory?: string,
) {
  const task = NSTask.alloc().init()
  task.setLaunchPath(executable)
  task.setArguments(args)
  if (directory) task.setCurrentDirectoryPath(directory)
  task.launch()
  task.waitUntilExit()
  if (Number(task.terminationStatus()) !== 0)
    throw new Error('文档打包失败：' + executable.split('/').pop())
}
export function copyFile(from: string, to: string) {
  if (!manager().copyItemAtPath_toPath_error(from, to, null))
    throw new Error('无法复制文档资源')
}
export const nativeFiles: FilePort = {
  slice(path, offset, length) {
    const target = path + '.chunk-' + String(NSUUID.UUID().UUIDString())
    manager().createFileAtPath_contents_attributes(target, null, null)
    const source = NSFileHandle.fileHandleForReadingAtPath(path),
      destination = NSFileHandle.fileHandleForWritingAtPath(target)
    if (!source || !destination) {
      source?.closeFile()
      destination?.closeFile()
      remove(target)
      throw new Error('无法打开分片文件')
    }
    try {
      source.seekToFileOffset(offset)
      let remaining = length
      while (remaining > 0) {
        const data = source.readDataOfLength(Math.min(64 * 1024, remaining))
        if (!data || !Number(data.length())) throw new Error('源文件读取不完整')
        destination.writeData(data)
        remaining -= Number(data.length())
      }
      return target
    } catch (error) {
      remove(target)
      throw error
    } finally {
      source.closeFile()
      destination.closeFile()
    }
  },
  remove,
}
export function writeMultipart(
  sourcePath: string,
  name: string,
): { path: string; boundary: string; cleanup(): void } {
  const boundary =
    'KitBoundary' + String(NSUUID.UUID().UUIDString()).replace(/-/g, '')
  const path = sourcePath + '.multipart'
  manager().createFileAtPath_contents_attributes(path, null, null)
  const output = NSFileHandle.fileHandleForWritingAtPath(path),
    input = NSFileHandle.fileHandleForReadingAtPath(sourcePath)
  if (!output || !input) {
    output?.closeFile()
    input?.closeFile()
    remove(path)
    throw new Error('无法创建上传请求体')
  }
  try {
    const prefix =
      '--' +
      boundary +
      '\r\nContent-Disposition: form-data; name="file"; filename="' +
      name.replace(/["\r\n]/g, '_') +
      '"\r\nContent-Type: application/octet-stream\r\n\r\n'
    output.writeData(
      NSString.stringWithString(prefix).dataUsingEncoding(NSUTF8StringEncoding),
    )
    for (;;) {
      const data = input.readDataOfLength(64 * 1024)
      if (!Number(data.length())) break
      output.writeData(data)
    }
    output.writeData(
      NSString.stringWithString(
        '\r\n--' + boundary + '--\r\n',
      ).dataUsingEncoding(NSUTF8StringEncoding),
    )
  } catch (error) {
    remove(path)
    throw error
  } finally {
    input.closeFile()
    output.closeFile()
  }
  return { path, boundary, cleanup: () => remove(path) }
}
