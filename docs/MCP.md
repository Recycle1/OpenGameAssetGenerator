# 本地 MCP 白模接口

场景生成器桌面版内置一个**仅本机可访问**的 MCP 桥接服务，并附带一个 stdio MCP 服务：
AI 不用看截图猜坐标、也不用模拟鼠标点击，而是直接调用语义化的地图和白模工具。
适用于让 AI 创建、修改方块白模并导出 `white.zip`。

这是一套**专用 MCP**。普通的电脑操控型 AI 也能尝试拖拽界面，但面对方格、墙边和相机角度时
慢且不稳定；这里的接口把“地板格、墙段、门洞、相机、导出”做成有校验的原子操作，并返回
实时白模预览图供 AI 自检。

## 启动

1. 启动场景生成器（安装版，或在本仓库运行 `npm start`）。MCP 接口随桌面应用自动启动。
2. 在支持 stdio MCP 的客户端里登记本仓库的 `mcp/server.mjs`。例如：

```json
{
  "mcpServers": {
    "opengameassetgenerator": {
      "command": "node",
      "args": ["D:\\projects\\OpenGameAssetGenerator\\mcp\\server.mjs"],
      "cwd": "D:\\projects\\OpenGameAssetGenerator"
    }
  }
}
```

请按本机实际路径调整 `args`。客户端也可以直接运行 `npm run mcp` 对应的命令
`node mcp/server.mjs`。MCP 服务不需要常驻先启动：只要桌面应用在运行，AI 每次调用都会重新读取桥接信息；应用未启动时会得到明确的启动提示。

`cwd` 同时是 MCP 默认允许写出的目录。例如上面的配置允许把导出写到本仓库内的 `whitebox/white.zip`。

打包后的免安装目录和安装版也包含 MCP 服务，位置是
`<安装目录>\resources\app.asar.unpacked\mcp\server.mjs`（已在打包时从 asar 解包）。
把上面的 `args` 指向该文件、并把 `command` 保持为系统 `node` 即可；MCP 服务需要 Node.js 22.12+。
普通界面使用仍然不需要单独安装 Node.js。

### 在 DSH 中连接

仓库里的 `mcp/dsh-bundle` 是 DSH 的配置型 bundle，登记的服务器名是 `oga`，
工具会显示为 `mcp__oga__oga_get_map`、`mcp__oga__oga_set_layout` 等。
在 DSH 的插件管理中选择「添加插件」并选这个目录（或使用
`plugin_manager` 的 `install_bundle`，`target` 填该目录的绝对路径）即可。
安装后确认场景生成器已经打开，再直接让助手调用上述工具。`cordis.patch.yml` 中写的是本机路径，
移动仓库后需要相应修改。

## 工具

| 工具 | 作用 |
| --- | --- |
| `oga_get_map` | 读取当前地板格、墙段、门、配置、约束和摘要。先读再改，避免覆盖用户画好的内容。 |
| `oga_set_layout` | **整体替换**布局；接收地板格、墙段、可选配置，立即重建 3D 白模并适配视角。 |
| `oga_set_config` | 只改配置：`tile`、`thick`、`height`、`doorW`、`doorH`、`elevation`、`azimuth`、`resolution` 等。 |
| `oga_render_preview` | 用当前相机渲染白模 PNG，并作为 MCP 图片内容返回；最长边默认 960px。 |
| `oga_export_whitebox` | 正式导出白模 ZIP 到磁盘，默认 `whitebox/white.zip`，已存在时必须传 `overwrite:true`。 |

### 坐标约定

- 地板格 `[x,z]` 使用整数，覆盖 `x..x+1`、`z..z+1`。可以写 `[x,z]`、`"x,z"` 或 `{x,z}`。
- 墙段 `axis:"h"` 沿 x 轴，位于 `z` 这条线上，从 `(x,z)` 到 `(x+1,z)`。
- 墙段 `axis:"v"` 沿 z 轴，位于 `x` 这条线上，从 `(x,z)` 到 `(x,z+1)`。
- `type` 为 `outer`（外墙）或 `inner`（内墙）。
- 门只能放在已有墙段上：`door:{ "w": 40, "h": 70 }`，单位与 `tile`、`height` 相同（世界单位）；
  `door:true` 使用当前配置的 `doorW`/`doorH`。`w` 不能大于 `tile`，`h` 不能大于 `height`。
- 平面图里 z 向下；3D 坐标由应用换算。白模导出使用当前 3D 相机。

### 示例：让 AI 建一个带内墙和门的房间

先调用 `oga_get_map`，再调用 `oga_set_layout`：

```json
{
  "floors": [[0, 0], [1, 0], [0, 1], [1, 1]],
  "walls": [
    { "axis": "h", "x": 0, "z": 0, "type": "outer" },
    { "axis": "h", "x": 1, "z": 0, "type": "outer" },
    { "axis": "h", "x": 0, "z": 2, "type": "outer" },
    { "axis": "h", "x": 1, "z": 2, "type": "outer" },
    { "axis": "v", "x": 0, "z": 0, "type": "outer" },
    { "axis": "v", "x": 0, "z": 1, "type": "outer" },
    { "axis": "v", "x": 2, "z": 0, "type": "outer" },
    { "axis": "v", "x": 2, "z": 1, "type": "outer" },
    { "axis": "h", "x": 0, "z": 1, "type": "inner", "door": { "w": 40, "h": 70 } },
    { "axis": "h", "x": 1, "z": 1, "type": "inner" }
  ],
  "config": { "resolution": 1024, "elevation": 45, "azimuth": 25 }
}
```

然后调用 `oga_render_preview` 查看图片。若不满意，可用 `oga_set_config` 调整视角或尺寸，
再次 `oga_render_preview`，最后调用 `oga_export_whitebox`。

推荐给 AI 的指令：

> 先用 oga_get_map 读取当前地图；按我的描述用 oga_set_layout 建白模；用 oga_render_preview 查看并自行修正；确认后用 oga_export_whitebox 导出。

## 白模 ZIP

`oga_export_whitebox` 返回并写入的 ZIP 与界面中「白模 ZIP」一致，包含：

- `white.png`：白模合成图；
- `layers/*.png`：地板、四类墙材质层、投影、轮廓线；
- `game/*.png`、`game/navigation.json`、`game/WallOverlay.gdshader`、`game/使用说明.txt`；
- `textures.txt`、`asset-list.json`、`map.json`、`collision.json`、`layers.json`。

`map.json` 可直接用编辑器的「载入 JSON」重新打开。导出不会自动覆盖编辑器已有的地图文件。

## 安全与边界

- 桥接 HTTP 服务只监听 `127.0.0.1` 的随机端口；每次启动生成新的随机令牌，令牌写在这个用户的数据目录：
  Windows 为 `%APPDATA%\场景生成器\mcp-bridge.json`。MCP 服务只通过它连接。
- 可用环境变量 `OGA_MCP_DISABLE=1` 关闭应用内桥接（调试端口可用 `OGA_MCP_PORT` 固定）。
- 如果应用和 MCP 服务使用了自定义数据目录，两者应设置相同的 `OGA_USER_DATA_DIR`；或用
  `OGA_MCP_BRIDGE_FILE` 指向实际桥接文件。
- `oga_export_whitebox` 的 `output_path` 必须位于 MCP 进程启动目录之内；相对路径基于该目录。
- 当前范围是白模，不包含贴图导入和带材质场景导出；也不提供任意键鼠操控。应用必须处于运行状态。
- 操作成功后编辑器的地图和 3D 预览会立即更新；没有单独的“撤销 MCP”按钮，建议先 `oga_get_map` 并在修改前保留原数据。

## 验证

```powershell
npm test                 # 更新器 + 桥接鉴权 + MCP stdio 协议与工具
npm run test:mcp-e2e     # 真实 Electron 窗口：建布局、预览、经 stdio 导出并检查 ZIP
npm run test:e2e         # 原有界面端到端测试
```

`test-results/mcp-preview.png` 和 `test-results/mcp-whitebox.zip` 是 MCP 端到端测试生成的样例。
