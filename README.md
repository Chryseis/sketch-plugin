# Sketch 上传插件

在 Sketch 中选择当前页画板，将设计稿上传到 Sketch 协作项目。可以新建设计稿，也可以按画板 ID 合并到已有设计稿的新版本。

## 开发与安装

使用 Node 22.12 或更新版本，以及 Sketch 2026.1 或更新版本。

```sh
npm ci
npm run check
npm run package
```

解压 `dist/SketchUpload-<版本>.zip`，双击包内的 `SketchUpload.sketchplugin`。在 Sketch 的「插件 → Sketch 设计稿上传 → 上传设计稿」打开面板。开发中可运行 `npm run install:dev` 链接构建产物到本机 Sketch，再用 `npm run dev` 监听源码。更改宿主代码后重启 Sketch。

| 环境 | API 地址                      | 网页地址                |
| ---- | ----------------------------- | ----------------------- |
| 开发 | `http://localhost:7001/api`   | `http://localhost:7004` |
| 生产 | `https://api.chryseis.cn/api` | `SKETCH_WEB_BASE_URL`   |

构建时可用环境变量 `SKETCH_API_BASE_URL` 和 `SKETCH_WEB_BASE_URL` 覆盖地址，也可在本地使用 `.env.dev.local` 或 `.env.prod.local`。API 地址应包含服务的 `/api` 前缀。生产环境的 API 和网页地址均使用 HTTPS。

## 使用方法

1. 输入已开通的邮箱，点击发送验证码，再输入收到的六位验证码。服务端验证登录状态，插件在 macOS 钥匙串中保存按 API 地址区分的会话。
2. 选择当前页画板和有上传权限的项目。选择已有设计稿会按画板 ID 合并新版本，上传中新旧共有的画板以本次为准，旧稿独有画板会保留。源文件由 Sketch 保留。
3. 等待服务端解析。完成后可继续上传，或点击「查看上传文件」在浏览器打开相应设计稿。
4. 上传提交前可取消分片。提交后停止查看只会停止本地轮询，可回到面板刷新任务状态。

## GitHub Actions

- PR 和 `main` 会执行检查并生成 `sketch-plugin-development` 制品，内含可安装的 ZIP。
- 正式发布前，在私有仓库的 **Settings → Secrets and variables → Actions → Variables** 新建 `SKETCH_WEB_BASE_URL`，填写实际的 Sketch Web HTTPS 站点地址，如部署在子路径则包含该路径。
- 更新并提交 `package.json` 和锁文件中的版本，确认 `main` 通过检查，再推送对应标签。例如版本为 `1.0.0` 时使用 `git tag v1.0.0` 和 `git push origin v1.0.0`。流水线验证标签与包版本，构建生产 ZIP，并将它加入 GitHub Release。
- 本地执行 `SKETCH_WEB_BASE_URL=https://app.example.com npm run package:prod` 可验证生产包构建。构建地址随安装包固定。

## 测试

- `npm run check` 运行类型检查、Lint、Vitest 和构建。协议测试使用本地 HTTP 服务验证验证码、Cookie 会话、原生响应、分片和取消。
- `npm run test:sketch` 使用本机 Sketch 和合成文档验证原生 Cookie、钥匙串恢复、选中画板打包、原文档完整和分片上传。测试结果保存于 `.artifacts/sketch-smoke/`。
- `npm run dev:ui` 启动浏览器 UI 预览。可输入样例邮箱和任意六位数字查看上传页，使用 `?preview=result` 预览成功页。
