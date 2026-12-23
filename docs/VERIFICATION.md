# 本地验证记录

验证日期：2026-12-23（Asia/Shanghai）。验证对象为本仓库当前工作区的 Windows x64 构建。

## 自动化测试

| 检查 | 结果 |
| --- | --- |
| `npm test`（13 项） | 通过：每次启动仅自动检测一次、检测不下载、下载不安装、用户确认后才安装、失败重试、错误映射 |
| `node tests/e2e.mjs` | 通过：真实 Electron 窗口、手动检测、显式更新界面、演示地图和 WebGL 图层工作台 |
| `node tests/packaged-smoke.mjs` | 通过：安装后的 exe 可启动，`app.isPackaged === true`，版本和中文产品名正确 |
| `npm run verify:release` | 通过：v1.0.0、`package-lock.json`、GitHub 发布配置和构建产物一致 |

![启动后自动显示有新版本](auto-new-version.png)

![有新版本及下载入口](update-dialog.png)

## Windows 安装与卸载

1. 静默安装 `OpenGameAssetGenerator-Setup-1.0.0.exe` 到独立测试目录，退出码为 0。
2. 开始菜单快捷方式存在；`HKCU` 卸载项显示 `场景生成器 1.0.0`。
3. 启动已安装的 exe，打包冒烟测试通过。
4. 运行测试安装目录中的卸载器，退出码为 0；安装目录、开始菜单快捷方式、卸载注册表项均被清理。

## 自动检测与新版本提示

为避免在正式 GitHub 仓库提前创建 1.0.1 发行版，本地验证使用 electron-builder 额外构建的 1.0.1 安装程序和临时 `generic` 更新源，模拟 GitHub Releases 的 `latest.yml + 安装包 + blockmap`。正式安装版仍然固定从 `Recycle1/OpenGameAssetGenerator` 的 GitHub Releases 读取更新。

1. 安装最终的 1.0.0 安装包，界面显示当前版本 `v1.0.0`。
2. 打开应用后**不做任何点击**。约 1.8 秒后应用自动检测一次，标题栏变为「有新版本 v1.0.1」，右上角出现「有新版本」提示。
3. 应用状态为 `available`，`automatic: true`；更新缓存目录不存在，说明只检测、没有下载。
4. 继续等待 2.5 秒，日志中 `Checking for update` 只有一条：每次启动只自动检测一次。
5. 点击提示中的「查看更新」，窗口显示「有新版本 v1.0.1」、当前/新版本对比和「下载更新」按钮，不会自动开始下载。

## 下载后不会自动安装

1. 点击「下载更新」，等待安装包下载完成。日志记录 `[updater] downloaded 1.0.1; waiting for user confirmation`。
2. 窗口显示「新版本 1.0.1 已下载」，主按钮是「立即重启并安装」；此时安装目录仍是 `1.0.0`，日志中没有 `Install on explicit quitAndInstall`。
3. 点击「暂不安装」并正常关闭应用，等待 3.5 秒：安装目录仍为 `1.0.0`，没有安装器或新进程启动。
4. 再次打开应用，日志显示又只自动检测了一次；应用仍为 `1.0.0`，提示「有新版本」，不会因为上次已经下载过就自动安装。

## 用户确认安装后的升级

1. 在更新窗口点击「下载更新」，再点击唯一的新按钮「立即重启并安装」。
2. 日志依次记录：

   ```text
   [updater] downloaded 1.0.1; waiting for user confirmation
   [updater] user confirmed install of 1.0.1; restarting
   Install on explicit quitAndInstall
   Install: isSilent: true, isForceRunAfter: true
   Executing: ...\OpenGameAssetGenerator-Setup-1.0.1.exe with args: --updated,/S,--force-run
   ```

3. 安装完成后自动出现新进程：`场景生成器.exe --updated`。安装目录下 `resources/app.asar` 的 `package.json` 版本变为 `1.0.1`。
4. 新进程日志记录 `[app] started v1.0.1 packaged=true electron=45.8.2`，窗口标题为「场景生成器 · 地图资产编辑器」。
5. 对升级后的已安装 exe 再运行打包冒烟测试，版本断言为 `1.0.1`，通过。
6. 测试结束后卸载并确认安装目录、开始菜单快捷方式和卸载注册表项均已删除。

原始日志保留在 [包含两次启动的更新日志](verification/update-from-1.0.0.log) 和 [升级后启动日志](verification/relaunched-1.0.1.log)。两次启动各有一条 `Checking for update`；旧日志中没有任何在用户确认前触发的安装记录。

日志里的 `Cannot download differentially, fallback to full download` 是本地测试源没有提供旧版 blockmap 后自动回退到完整安装包下载，不影响完整性校验和升级结果。
