# 场景生成器 MCP

这个配置连接本机 OpenGameAssetGenerator 的 stdio MCP 服务，把白模工具暴露为
`mcp__oga__<tool>`。

## 使用前

启动场景生成器桌面应用，等地图编辑器主界面出现。MCP 服务本身由 DSH 启动；应用未运行时，
工具会返回明确的启动提示。

## 工具

- `oga_get_map`：读取当前地图、配置和约束。
- `oga_set_layout`：整体设置地板格、墙段、门洞和配置。
- `oga_set_config`：修改墙高、墙厚、相机角度、导出分辨率等。
- `oga_render_preview`：返回当前相机的白模 PNG 预览。
- `oga_export_whitebox`：导出正式白模 ZIP，默认写到
  `D:\projects\OpenGameAssetGenerator\whitebox\white.zip`。

## 典型用法

让助手：

1. 先调用 `oga_get_map`；
2. 按描述调用 `oga_set_layout` 建白模；
3. 调用 `oga_render_preview` 看图并修正；
4. 最后调用 `oga_export_whitebox` 导出。

## 边界

- 仅支持白模，不包含贴图导入或带材质场景导出。
- 应用必须处于运行状态；导出路径限制在 MCP 启动目录内。
- 修改地图会立即作用于编辑器，但不会自动保存原地图文件；导出的 ZIP 内含 `map.json`。
