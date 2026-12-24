# 场景生成器 · OpenGameAssetGenerator

把二维地图布局、材质贴图和投影合成工作流装进一个 Windows 桌面应用。绘制平面布局、导入贴图、生成白模与最终场景 ZIP，全部处理都在本机完成；安装版还内置了基于 GitHub Releases 的新版本检测和确认式更新。

![场景生成器桌面界面](docs/screenshot.png)

## 产品能力

- **Windows exe 安装版**：`electron-builder` 生成 x64 NSIS 安装程序，带应用图标、桌面快捷方式、开始菜单入口和卸载器。
- **应用内检测更新**：标题栏右侧的「检测更新」按钮读取 GitHub 最新正式版，显示版本、更新说明、下载进度和错误提示。
- **每次启动自动检测**：安装版在每次打开约 1.8 秒后自动检测一次；如果有新版本，标题栏显示「有新版本」并弹出右上角提示。
- **不静默下载或安装**：检测只会告知有新版本，不会自动下载或安装。用户点击「下载更新」后才下载；下载完成后仍停留在「新版本已下载」，必须再点击「立即重启并安装」才会安装。关闭应用时不会偷偷安装。
- **失败可恢复**：更新源、校验或网络出错时给出中文说明和「重试」；未确认安装的更新会保持下载状态，下次打开不会自动安装。
- **离线可用**：地图编辑、贴图导入、白模和场景导出不依赖服务器。只有检测或下载更新时访问 GitHub。
- **内置本地 MCP 白模接口**：AI 可通过 stdio MCP 读取地图、整体设置布局、调整相机、查看白模预览并导出 `white.zip`，不需要模拟鼠标点击。仅在桌面应用运行时可用，桥接只监听本机回环地址。详见 [本地 MCP 白模接口](docs/MCP.md)。

## 下载与更新

安装包和 `latest.yml` 由 [GitHub Releases](https://github.com/Recycle1/OpenGameAssetGenerator/releases) 发布。下载 `OpenGameAssetGenerator-Setup-<版本>.exe` 后按向导安装即可，不需要单独安装 Node.js 或 Python。

更新流程：

1. 每次启动应用约 1.8 秒后自动检测一次；也可以随时点击标题栏的「检测更新」手动检测。
2. 有新版本时，标题栏显示「有新版本 vX」，右上角弹出提示，更新窗口列出更新说明。
3. 点击「下载更新」后，应用才下载安装包并由 `electron-updater` 校验；这一步不会安装。
4. 下载完成后显示「新版本已下载」。只有点击「立即重启并安装」，应用才会关闭、安装并自动重新打开新版本。
5. 点击「暂不安装」或关闭更新窗口不会安装；直接退出应用也不会安装。

更新日志保存在 `%APPDATA%\场景生成器\logs\update.log`。安装/卸载不会删除这里的数据，也不会删除你手动保存的地图文件。

> 当前构建未配置商业代码签名证书，Windows 可能显示“未知发布者”，这属于 SmartScreen 的签名提示。更新包仍会按照发行清单 `latest.yml` 里的 SHA-512 校验；如果后续配置了签名证书，工作流会直接使用对应的证书机密完成签名。

## 本地开发

环境：Windows 10/11 x64、Node.js 22.12 或更新版本（CI 使用 Node.js 24）。

```powershell
npm ci
npm start            # 启动 Electron 桌面开发版（会自动准备 Electron 运行时）
npm run dev          # 只在浏览器里开发前端，不启用应用内更新
npm test             # 自动检测一次、显式确认下载安装、错误映射等单元测试
npm run test:e2e     # 启动真实 Electron 窗口检查检测入口、更新窗口与 WebGL 图层工作台
npm run test:mcp-e2e # 真实 Electron + MCP stdio：建白模、取预览、导出并检查 ZIP
npm run build        # 生成 dist/index.html 和可直接双击的 Offline.html
npm run dist         # 生成 release/OpenGameAssetGenerator-Setup-1.0.0.exe
```

`npm run pack` 只生成未安装目录，适合快速检查。`npm run test:packaged` 可以冒烟检查 `release/win-unpacked` 或通过 `OGA_E2E_EXECUTABLE` 指定的安装版 exe。开发模式或浏览器打开时，更新窗口会显示“当前是开发预览版”；把 `OGA_FORCE_DEV_UPDATER=1` 与 `dev-app-update.yml` 配合可用于调试检查流程。

Electron 45 的 `npm ci` 不会自动下载运行时，所以 `npm start` 和 `npm run test:e2e` 会先执行 `install-electron --no`。如果所在网络无法直接访问 GitHub，可先设置 `$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"`；打包时如果 electron-builder 的二进制下载也被阻断，可再设置 `$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"`。GitHub Actions 托管运行器不需要这些镜像变量。

直接双击 `Offline.html` 仍然可用，它是 `npm run build` 自动生成的单文件浏览器版，不包含桌面更新能力。

## 发布新版本

仓库已经配置 `publish` 指向 `Recycle1/OpenGameAssetGenerator`。发布只需推送与 `package.json` 版本一致的 `v*` 标签，GitHub Actions 会测试、构建并创建正式 Release：

```powershell
npm version patch --no-git-tag-version
git add package.json package-lock.json
git commit -m "release: v1.0.1"
git tag v1.0.1
git push origin main --follow-tags
```

把 `patch` 换成 `minor` 或 `major` 可发布对应级别的版本；也可以直接编辑 `package.json` 版本后执行 `npm install --package-lock-only` 再提交打标签。`npm run verify:release` 会检查包、锁文件和标签版本是否一致，以及发布配置是否完整。

`.github/workflows/release.yml` 执行以下步骤：

- `npm test` 与 `npm run build`；
- `npm run verify:release`；
- `electron-builder --win nsis --x64 --publish never` 只构建，不在构建阶段并发上传；
- 使用 GitHub CLI 一次性创建或更新同一个 Release，上传安装包、`latest.yml` 和 blockmap，并保留 Actions artifact。

发布工作流通过内置 `GITHUB_TOKEN` 发布，已在工作流中声明 `contents: write`。如果企业策略禁止写权限，需要把仓库 **Settings → Actions → General → Workflow permissions** 设为允许读写，或换用拥有 `contents: write` 的 PAT。

不建议在本地手动上传发行版：应用内更新依赖 electron-builder 同时生成的 `latest.yml`、安装包和 blockmap，并依赖同一个 GitHub Release 标签。工作流不使用 `electron-builder --publish always`，因为 NSIS 构建时它可能并发启动两个 GitHub publisher，争抢创建同一个标签的 Release，导致安装包和 blockmap 被拆到两个 Release；现在由 `gh release create/upload` 在构建完成后统一发布。

更完整的测试矩阵与从 1.0.0 实际升级到 1.0.1 的本地记录见 [验证记录](docs/VERIFICATION.md)。

### 代码签名

未签名安装包可以直接构建和更新，但可能触发 SmartScreen 提示。正式对外分发时，建议在仓库 Secrets 中配置 `CSC_LINK` 与 `CSC_KEY_PASSWORD`；发布工作流已经把这两个 Secret 映射到构建环境，配置后 electron-builder 会完成签名。若签名主体固定，再在 `package.json` 的 `build.win.publisherName` 写入证书主体名，让 `electron-updater` 额外校验发布者签名。

## 更新器设计

```text
启动约 1.8 秒后自动检测一次 ─┐
标题栏「检测更新」手动检测 ──┴─→ 主进程 UpdateController
                                      │
                                      ├─ electron-updater ─ GitHub Releases/latest.yml
                                      │                        └─ 新安装包 + SHA-512
                                      ▼
                         有新版本：标题栏标记 + 右上角提示 + 更新窗口
                                      │ 用户点击「下载更新」
                                      ▼
                         下载、校验 →「新版本已下载」（不安装）
                                      │ 用户点击「立即重启并安装」
                                      ▼
                         quitAndInstall → 安装 → 自动启动新版本
```

关键实现：

| 文件 | 职责 |
| --- | --- |
| `electron/main.cjs` | 单实例窗口、安全设置、IPC 白名单、日志 |
| `electron/updater.cjs` | 单次自动检测、手动检测、下载、显式安装和状态机 |
| `electron/updater-utils.cjs` | 版本规范化、发行说明转纯文本、错误说明、官方链接 |
| `electron/preload.cjs` | 只向页面暴露更新所需的最小 API，不暴露 Node.js |
| `src/updater.js` / `src/updater.css` | 标题栏更新入口与更新中心窗口 |
| `tests/updater.test.cjs` | 用假的 `autoUpdater` 验证检测、下载、等待确认、安装、失败重试和每次启动单次自动检测 |
| `tests/e2e.mjs` | Playwright 驱动 Electron，验证标题栏、手动检测、显式更新界面和图层工作台 |

更新器不执行来自网络的脚本或任意命令：它只调用 `electron-updater`，下载目标来自 `package.json` 中固定的 GitHub 仓库，页面没有 Node.js 权限；所有外链只会以官方 Releases 地址在系统浏览器中打开。`autoDownload` 与 `autoInstallOnAppQuit` 都关闭，只有用户依次点击「下载更新」和「立即重启并安装」才会完成更新。

## 目录结构

```text
electron/                 主进程、preload、更新控制器
src/                      地图编辑器与更新窗口前端
build/                    应用图标
scripts/                  图标生成、构建后处理、发布校验
tests/                    Node 单元测试与 Electron 端到端测试
.github/workflows/        CI 与 Windows Release 发布流水线
dist/                     构建产物（不提交）
release/                  安装包和自动更新清单（不提交）
```

## 当前边界

- 发布目标是 Windows x64 的 NSIS 安装包；没有生成 macOS、Linux 或免安装单文件 exe。
- 更新是整包下载，不做源码热替换或增量补丁；这保证每次启用的是经过校验的完整版本。
- 应用内更新只对正式 Release 生效，GitHub 的草稿和预发布版本不会被安装版自动选中。
- 安装、卸载和覆盖升级都写入当前用户的安装目录，不要求管理员权限；如果手动把应用安装到受保护目录，更新可能因权限失败，此时界面会提示手动重新安装。

## 许可证

[Apache License 2.0](LICENSE)
