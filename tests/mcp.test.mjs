import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import bridgeModule from "../electron/mcp-bridge.cjs";

const { startMcpBridge } = bridgeModule;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverPath = path.join(root, "mcp", "server.mjs");
const TINY_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function rpcClient(child) {
  let buffer = "";
  let nextId = 1;
  const pending = new Map();
  const stderr = [];
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => stderr.push(chunk));
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      const pendingCall = pending.get(message.id);
      if (pendingCall) {
        pending.delete(message.id);
        clearTimeout(pendingCall.timer);
        pendingCall.resolve(message);
      }
    }
  });
  function request(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP request timed out: ${method}\n${stderr.join("")}`));
      }, 5000);
      pending.set(id, { resolve, timer });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }
  function notify(method, params) {
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }
  return { request, notify };
}

test("loopback MCP bridge authenticates and cleans up its info file", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "oga-bridge-test-"));
  const infoFile = path.join(directory, "mcp-bridge.json");
  const received = [];
  const bridge = await startMcpBridge({
    infoFile,
    call: async (operation, args) => {
      received.push({ operation, args });
      return { ok: true, operation };
    },
  });
  try {
    const info = JSON.parse(fs.readFileSync(infoFile, "utf8"));
    assert.equal(info.url, bridge.url);
    assert.ok(info.token.length > 30);
    assert.equal((await fetch(`${bridge.url}/health`)).status, 200);

    const call = (token, body) =>
      fetch(`${bridge.url}/call`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
    assert.equal((await call("", { operation: "get_map" })).status, 401);
    assert.equal((await call("wrong", { operation: "get_map" })).status, 401);
    const response = await call(info.token, {
      operation: "set_config",
      args: { patch: { height: 64 } },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ok: true,
      result: { ok: true, operation: "set_config" },
    });
    assert.deepEqual(received, [
      { operation: "set_config", args: { patch: { height: 64 } } },
    ]);
  } finally {
    await bridge.close();
  }
  assert.equal(fs.existsSync(infoFile), false);
  fs.rmSync(directory, { recursive: true, force: true });
});

test("stdio MCP server exposes semantic whitebox tools end to end", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "oga-mcp-test-"));
  const workspace = path.join(directory, "workspace");
  fs.mkdirSync(workspace);
  const infoFile = path.join(directory, "mcp-bridge.json");
  const token = "test-token";
  const calls = [];
  const fakeBridge = http.createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/call") {
      response.writeHead(404).end();
      return;
    }
    if (request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401).end();
      return;
    }
    const body = await readBody(request);
    calls.push(body);
    let result;
    if (body.operation === "get_map") {
      result = {
        summary: { floors: 1, walls: 4, doors: 1 },
        map: { version: 1, floors: ["0,0"], walls: [["h,0,0", { type: "outer" }]] },
      };
    } else if (body.operation === "render_preview") {
      result = {
        mimeType: "image/png",
        width: 320,
        height: 240,
        base64: TINY_PNG,
        note: "preview",
      };
    } else if (body.operation === "export_whitebox") {
      const zip = Buffer.from("PK-test-whitebox");
      result = {
        mimeType: "application/zip",
        width: 320,
        height: 240,
        bytes: zip.length,
        base64: zip.toString("base64"),
        files: ["white.png", "map.json", "game/navigation.json"],
      };
    } else if (body.operation === "set_layout") {
      result = { summary: { floors: 2, walls: 5, doors: 0 } };
    } else {
      response.writeHead(500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ ok: false, error: "unknown fake operation" }));
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ ok: true, result }));
  });
  const port = await listen(fakeBridge);
  fs.writeFileSync(
    infoFile,
    JSON.stringify({ version: 1, url: `http://127.0.0.1:${port}`, token }),
  );

  const child = spawn(process.execPath, [serverPath], {
    cwd: workspace,
    env: { ...process.env, OGA_MCP_BRIDGE_FILE: infoFile },
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(async () => {
    if (child.exitCode === null) child.kill();
    await closeServer(fakeBridge);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const client = rpcClient(child);

  const initialized = await client.request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "oga-test", version: "1.0.0" },
  });
  assert.equal(initialized.result.protocolVersion, "2025-06-18");
  assert.equal(initialized.result.serverInfo.name, "opengameassetgenerator");
  assert.ok(initialized.result.capabilities.tools);
  client.notify("notifications/initialized", {});

  const listed = await client.request("tools/list", {});
  assert.deepEqual(
    listed.result.tools.map((tool) => tool.name),
    [
      "oga_get_map",
      "oga_set_layout",
      "oga_set_config",
      "oga_render_preview",
      "oga_export_whitebox",
    ],
  );
  const layoutTool = listed.result.tools.find(
    (tool) => tool.name === "oga_set_layout",
  );
  assert.deepEqual(layoutTool.inputSchema.required, ["floors", "walls"]);

  const mapResponse = await client.request("tools/call", {
    name: "oga_get_map",
    arguments: {},
  });
  assert.equal(mapResponse.result.isError, undefined);
  assert.equal(JSON.parse(mapResponse.result.content[0].text).summary.floors, 1);

  const previewResponse = await client.request("tools/call", {
    name: "oga_render_preview",
    arguments: { max_size: 320 },
  });
  const image = previewResponse.result.content.find(
    (item) => item.type === "image",
  );
  assert.equal(image.mimeType, "image/png");
  assert.equal(image.data, TINY_PNG);
  assert.deepEqual(calls.at(-1), {
    operation: "render_preview",
    args: { max_size: 320 },
  });

  const exportResponse = await client.request("tools/call", {
    name: "oga_export_whitebox",
    arguments: { output_path: "out/model.zip" },
  });
  const exported = JSON.parse(exportResponse.result.content[0].text);
  assert.equal(exported.ok, true);
  assert.equal(exported.bytes, Buffer.byteLength("PK-test-whitebox"));
  assert.equal(
    fs.readFileSync(path.join(workspace, "out", "model.zip"), "utf8"),
    "PK-test-whitebox",
  );
  assert.deepEqual(calls.at(-1), { operation: "export_whitebox", args: {} });

  const overwriteRefused = await client.request("tools/call", {
    name: "oga_export_whitebox",
    arguments: { output_path: "out/model.zip" },
  });
  assert.equal(overwriteRefused.result.isError, true);
  assert.match(overwriteRefused.result.content[0].text, /overwrite:true/);

  const escaped = await client.request("tools/call", {
    name: "oga_export_whitebox",
    arguments: { output_path: "../outside.zip" },
  });
  assert.equal(escaped.result.isError, true);
  assert.match(escaped.result.content[0].text, /启动目录/);

  const nested = await client.request("tools/call", {
    name: "oga_set_layout",
    arguments: { floors: [[0, 0]], walls: [] },
  });
  assert.equal(JSON.parse(nested.result.content[0].text).summary.floors, 2);

  const unknown = await client.request("tools/call", {
    name: "oga_missing",
    arguments: {},
  });
  assert.equal(unknown.error.code, -32602);
});
