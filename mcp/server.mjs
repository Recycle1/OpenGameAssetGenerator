#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SERVER_INFO = {
  name: "opengameassetgenerator",
  version: "1.0.0",
};
const PROTOCOL_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
];

const CONFIG_PROPERTIES = {
  tile: { type: "number", minimum: 16, maximum: 256 },
  thick: { type: "number", minimum: 2, maximum: 128 },
  height: { type: "number", minimum: 8, maximum: 512 },
  doorW: { type: "number", minimum: 4, maximum: 256 },
  doorH: { type: "number", minimum: 4, maximum: 512 },
  elevation: { type: "number", minimum: 0, maximum: 89 },
  azimuth: { type: "number", minimum: -180, maximum: 180 },
  lightX: { type: "number", minimum: -2000, maximum: 2000 },
  lightZ: { type: "number", minimum: -2000, maximum: 2000 },
  resolution: { type: "integer", minimum: 256, maximum: 4096 },
  styleMix: { type: "number", minimum: 0, maximum: 1 },
  castPower: { type: "number", minimum: 0, maximum: 1 },
  softness: { type: "number", minimum: 0, maximum: 32 },
  doorTint: { type: "number", minimum: 0, maximum: 1 },
  edgeWidth: { type: "number", minimum: 0, maximum: 5 },
  edgeDark: { type: "number", minimum: 0, maximum: 1 },
  edgeMix: { type: "number", minimum: 0, maximum: 1 },
  edgeSmooth: { type: "number", minimum: 0, maximum: 1 },
  aoStrength: { type: "number", minimum: 0, maximum: 1 },
  relief: { type: "number", minimum: 0, maximum: 0.5 },
  saturation: { type: "number", minimum: 0, maximum: 1.5 },
};

const FLOOR_ITEM_SCHEMA = {
  anyOf: [
    {
      type: "array",
      items: { type: "integer" },
      minItems: 2,
      maxItems: 2,
    },
    { type: "string", pattern: "^-?\\d+,-?\\d+$" },
    {
      type: "object",
      properties: { x: { type: "integer" }, z: { type: "integer" } },
      required: ["x", "z"],
      additionalProperties: false,
    },
  ],
};

const WALL_ITEM_SCHEMA = {
  type: "object",
  properties: {
    axis: { type: "string", enum: ["h", "v"] },
    x: { type: "integer" },
    z: { type: "integer" },
    type: { type: "string", enum: ["outer", "inner"] },
    door: {
      anyOf: [
        { type: "boolean" },
        {
          type: "object",
          properties: {
            w: { type: "number", exclusiveMinimum: 0 },
            h: { type: "number", exclusiveMinimum: 0 },
          },
          additionalProperties: false,
        },
      ],
    },
  },
  required: ["axis", "x", "z", "type"],
  additionalProperties: false,
};

const TOOLS = [
  {
    name: "oga_get_map",
    description:
      "读取场景生成器当前地图：地板格、墙段、门、几何/相机/导出配置及约束。先调用它，再基于返回的 map 修改，避免覆盖用户已有内容。应用必须正在运行。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "oga_set_layout",
    description:
      "用语义数据整体替换当前地图并立即在编辑器中重建 3D 白模。地板是整数格 [x,z]（覆盖 x..x+1, z..z+1）；墙段 axis='h' 沿 x 轴、位于 z 线，从 (x,z) 到 (x+1,z)；axis='v' 沿 z 轴、位于 x 线，从 (x,z) 到 (x,z+1)。type 为 outer（外墙）或 inner（内墙）。门只能放在已有墙段上，door:{w,h} 使用世界单位（省略则用当前配置）。默认自动适配视角。省略 floors/walls 会清空，不是增量追加。",
    inputSchema: {
      type: "object",
      properties: {
        floors: { type: "array", items: FLOOR_ITEM_SCHEMA, maxItems: 4096 },
        walls: { type: "array", items: WALL_ITEM_SCHEMA, maxItems: 8192 },
        config: {
          type: "object",
          description: "可选，只修改给出的几何、相机或导出配置。",
          properties: CONFIG_PROPERTIES,
          additionalProperties: false,
        },
        fit: {
          type: "boolean",
          default: true,
          description: "默认重新适配 3D 预览与平面图；false 则保留相机目标。",
        },
      },
      required: ["floors", "walls"],
      additionalProperties: false,
    },
  },
  {
    name: "oga_set_config",
    description:
      "只修改地图配置（不替换布局）。常用：tile 地块尺寸、thick 墙厚、height 墙高、doorW/doorH 门尺寸、elevation/azimuth 俯视角与水平角、resolution 导出分辨率。默认自动适配视角。",
    inputSchema: {
      type: "object",
      properties: {
        patch: {
          type: "object",
          properties: CONFIG_PROPERTIES,
          additionalProperties: false,
        },
        fit: { type: "boolean", default: true },
      },
      required: ["patch"],
      additionalProperties: false,
    },
  },
  {
    name: "oga_render_preview",
    description:
      "按当前相机渲染一张正交白模预览 PNG 并直接返回图片。每次创建或调整布局后调用它检查构图、墙体、门洞和遮挡；不要仅凭坐标盲拍。默认最长边 960px。",
    inputSchema: {
      type: "object",
      properties: {
        max_size: {
          type: "integer",
          minimum: 128,
          maximum: 2048,
          default: 960,
          description: "预览图最长边像素数，不影响正式导出分辨率。",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "oga_export_whitebox",
    description:
      "用当前地图与配置正式导出白模 ZIP，并写入本地文件。包含 white.png、layers/*.png、game/* 遮罩与导航数据、map.json 等。请先调用 render_preview 确认，再导出。路径只能位于 MCP 服务启动目录之内。",
    inputSchema: {
      type: "object",
      properties: {
        output_path: {
          type: "string",
          description: "可选，默认 whitebox/white.zip；相对路径相对于 MCP 服务启动目录。",
        },
        overwrite: {
          type: "boolean",
          default: false,
          description: "目标文件已存在时必须显式设为 true 才覆盖。",
        },
      },
      additionalProperties: false,
    },
  },
];

class ToolError extends Error {}

function bridgeInfoFile() {
  if (process.env.OGA_MCP_BRIDGE_FILE)
    return path.resolve(process.env.OGA_MCP_BRIDGE_FILE);
  let userData;
  if (process.env.OGA_USER_DATA_DIR) {
    userData = path.resolve(process.env.OGA_USER_DATA_DIR);
  } else if (process.platform === "win32") {
    userData = path.join(
      process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"),
      "场景生成器",
    );
  } else if (process.platform === "darwin") {
    userData = path.join(os.homedir(), "Library", "Application Support", "场景生成器");
  } else {
    userData = path.join(os.homedir(), ".config", "场景生成器");
  }
  return path.join(userData, "mcp-bridge.json");
}

async function bridgeCall(operation, args = {}, timeoutMs = 120000) {
  const infoFile = bridgeInfoFile();
  let info;
  try {
    info = JSON.parse(await fs.promises.readFile(infoFile, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new ToolError(
        "找不到本地桥接信息。请先启动场景生成器桌面应用，等主界面出现后再试。",
      );
    }
    throw new ToolError(`无法读取本地桥接信息：${error.message}`);
  }
  let response;
  try {
    response = await fetch(new URL("/call", info.url), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${info.token}`,
      },
      body: JSON.stringify({ operation, args }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason =
      error?.name === "TimeoutError" ? "请求超时" : error?.cause?.code || error.message;
    throw new ToolError(
      `连接场景生成器失败（${reason}）。应用可能已退出或正在重启，请先启动应用再重试。`,
    );
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ToolError(`场景生成器返回了无法解析的响应（HTTP ${response.status}）`);
  }
  if (!response.ok || !payload.ok) {
    if (response.status === 401) {
      throw new ToolError(
        "桥接令牌已失效。场景生成器可能已重启；请稍后重试，或重启 MCP 客户端。",
      );
    }
    throw new ToolError(payload.error || `场景生成器请求失败（HTTP ${response.status}）`);
  }
  return payload.result;
}

function resolveOutputPath(requested) {
  const root = process.cwd();
  const target = path.resolve(root, requested || path.join("whitebox", "white.zip"));
  const relative = path.relative(root, target);
  if (
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new ToolError(
      `output_path 必须位于 MCP 服务启动目录内（${root}），收到：${requested}`,
    );
  }
  return target;
}

async function writeExport(args) {
  const outputPath = args.output_path;
  if (outputPath !== undefined && typeof outputPath !== "string")
    throw new ToolError("output_path 必须是字符串");
  if (outputPath === "") throw new ToolError("output_path 不能为空");
  if (args.overwrite !== undefined && typeof args.overwrite !== "boolean")
    throw new ToolError("overwrite 必须是布尔值");
  const target = resolveOutputPath(outputPath);
  const overwrite = args.overwrite === true;
  try {
    await fs.promises.access(target);
    if (!overwrite) {
      throw new ToolError(
        `目标已存在：${target}。确认要替换时请传 overwrite:true。`,
      );
    }
  } catch (error) {
    if (error instanceof ToolError) throw error;
    if (error?.code !== "ENOENT") throw error;
  }
  const result = await bridgeCall("export_whitebox", {}, 180000);
  const bytes = Buffer.from(result.base64, "base64");
  if (bytes.length !== result.bytes)
    throw new ToolError("ZIP 数据长度校验失败，未写入文件");
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  await fs.promises.writeFile(temporary, bytes);
  try {
    if (overwrite) await fs.promises.rm(target, { force: true });
    await fs.promises.rename(temporary, target);
  } catch (error) {
    await fs.promises.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
  return {
    ok: true,
    path: target,
    bytes: bytes.length,
    width: result.width,
    height: result.height,
    files: result.files,
  };
}

async function executeTool(name, args) {
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw new ToolError("工具参数必须是对象");
  switch (name) {
    case "oga_get_map": {
      if (Object.keys(args).length)
        throw new ToolError("oga_get_map 不接受参数");
      const result = await bridgeCall("get_map", {});
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    }
    case "oga_set_layout": {
      const result = await bridgeCall("set_layout", args);
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    }
    case "oga_set_config": {
      const result = await bridgeCall("set_config", args);
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    }
    case "oga_render_preview": {
      const result = await bridgeCall("render_preview", args);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              width: result.width,
              height: result.height,
              note: result.note,
            }),
          },
          { type: "image", mimeType: "image/png", data: result.base64 },
        ],
      };
    }
    case "oga_export_whitebox": {
      const result = await writeExport(args);
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    }
    default:
      throw new ToolError(`未知工具：${name}`);
  }
}

function errorResponse(id, code, message) {
  return {
    jsonrpc: "2.0",
    id: id === undefined ? null : id,
    error: { code, message },
  };
}

async function handleMessage(message) {
  if (!message || typeof message !== "object" || Array.isArray(message))
    return errorResponse(null, -32600, "Invalid Request");
  const hasId = Object.prototype.hasOwnProperty.call(message, "id");
  const { id, method } = message;
  if (message.jsonrpc !== "2.0" || typeof method !== "string") {
    return hasId ? errorResponse(id, -32600, "Invalid Request") : null;
  }
  if (!hasId) {
    // initialized, cancelled, progress and other notifications need no reply.
    return null;
  }
  try {
    if (method === "initialize") {
      const requested = message.params?.protocolVersion;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions:
            "Build whitebox scenes in the running OpenGameAssetGenerator desktop app. Read first with oga_get_map, edit semantically with oga_set_layout/oga_set_config, verify with oga_render_preview, then write white.zip with oga_export_whitebox.",
        },
      };
    }
    if (method === "ping") return { jsonrpc: "2.0", id, result: {} };
    if (method === "tools/list")
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    if (method === "tools/call") {
      const name = message.params?.name;
      const args = message.params?.arguments ?? {};
      if (typeof name !== "string")
        return errorResponse(id, -32602, "tools/call requires a tool name");
      if (!TOOLS.some((tool) => tool.name === name))
        return errorResponse(id, -32602, `Unknown tool: ${name}`);
      try {
        return {
          jsonrpc: "2.0",
          id,
          result: await executeTool(name, args),
        };
      } catch (error) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: error?.message || String(error),
              },
            ],
            isError: true,
          },
        };
      }
    }
    return errorResponse(id, -32601, `Method not found: ${method}`);
  } catch (error) {
    return errorResponse(id, -32603, error?.message || String(error));
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, newline).replace(/\r$/, "");
    buffer = buffer.slice(newline + 1);
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      process.stdout.write(JSON.stringify(errorResponse(null, -32700, "Parse error")) + "\n");
      continue;
    }
    void handleMessage(message).then((response) => {
      if (response !== null)
        process.stdout.write(JSON.stringify(response) + "\n");
    });
  }
});
process.stdin.on("end", () => {
  // Give already-dispatched calls a chance to settle, then let stdout flush.
  setTimeout(() => process.exit(0), 10);
});
process.stdout.on("error", () => {});
