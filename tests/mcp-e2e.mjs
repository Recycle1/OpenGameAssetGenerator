import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { _electron as electron } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "oga-mcp-e2e-user-"));
const mcpWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), "oga-mcp-e2e-work-"));
const results = path.join(root, "test-results");
fs.mkdirSync(results, { recursive: true });
const bridgeFile = path.join(userData, "mcp-bridge.json");

const env = {
  ...process.env,
  OGA_USER_DATA_DIR: userData,
  OGA_DISABLE_AUTO_UPDATE_CHECK: "1",
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.OGA_MCP_BRIDGE_FILE;
delete env.OGA_MCP_DISABLE;

let electronApp;
let child;
try {
  electronApp = await electron.launch({
    args: [root],
    cwd: root,
    env,
    timeout: 60000,
  });
  const page = await electronApp.firstWindow({ timeout: 60000 });
  await page.waitForSelector("#app > header.app-header", { timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__ogaMcpBridge), null, {
    timeout: 30000,
  });

  let info;
  for (let attempt = 0; attempt < 100 && !info; attempt++) {
    try {
      info = JSON.parse(fs.readFileSync(bridgeFile, "utf8"));
    } catch {
      await page.waitForTimeout(50);
    }
  }
  assert.ok(info, "the Electron main process did not publish its MCP bridge info");
  const call = async (operation, args = {}) => {
    const response = await fetch(`${info.url}/call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${info.token}`,
      },
      body: JSON.stringify({ operation, args }),
    });
    const payload = await response.json();
    assert.equal(response.status, 200, JSON.stringify(payload));
    assert.equal(payload.ok, true, JSON.stringify(payload));
    return payload.result;
  };

  const before = await call("get_map");
  assert.equal(before.summary.floors, 96);
  assert.ok(before.summary.walls > 0);
  assert.equal(before.map.config.elevation, 45);

  const floors = [];
  for (let x = 0; x < 3; x++) for (let z = 0; z < 2; z++) floors.push([x, z]);
  const walls = [];
  for (let x = 0; x < 3; x++) {
    walls.push({ axis: "h", x, z: 0, type: "outer" });
    walls.push({ axis: "h", x, z: 2, type: "outer" });
  }
  for (let z = 0; z < 2; z++) {
    walls.push({ axis: "v", x: 0, z, type: "outer" });
    walls.push({ axis: "v", x: 3, z, type: "outer" });
  }
  for (let x = 0; x < 3; x++) {
    walls.push({
      axis: "h",
      x,
      z: 1,
      type: "inner",
      ...(x === 1 ? { door: { w: 40, h: 70 } } : {}),
    });
  }
  const changed = await call("set_layout", {
    floors,
    walls,
    config: {
      tile: 64,
      height: 96,
      thick: 20,
      elevation: 45,
      azimuth: 32,
      resolution: 512,
    },
  });
  assert.deepEqual(
    {
      floors: changed.summary.floors,
      walls: changed.summary.walls,
      doors: changed.summary.doors,
    },
    { floors: 6, walls: 13, doors: 1 },
  );
  assert.equal(changed.map.config.azimuth, 32);
  assert.equal(changed.map.config.resolution, 512);

  const tuned = await call("set_config", {
    patch: { height: 120, thick: 16 },
  });
  assert.equal(tuned.map.config.height, 120);
  assert.equal(tuned.map.config.thick, 16);
  assert.equal(tuned.summary.walls, 13);
  const rejected = await fetch(`${info.url}/call`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${info.token}`,
    },
    body: JSON.stringify({
      operation: "set_config",
      args: { patch: { height: 1 } },
    }),
  });
  assert.equal(rejected.status, 500);
  assert.match((await rejected.json()).error, /height/);

  const preview = await call("render_preview", { max_size: 480 });
  assert.equal(preview.mimeType, "image/png");
  assert.ok(preview.width <= 480 && preview.height <= 480);
  const previewBytes = Buffer.from(preview.base64, "base64");
  assert.deepEqual([...previewBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  fs.writeFileSync(path.join(results, "mcp-preview.png"), previewBytes);

  child = spawn(process.execPath, [path.join(root, "mcp", "server.mjs")], {
    cwd: mcpWorkspace,
    env: { ...env, OGA_MCP_BRIDGE_FILE: bridgeFile },
    stdio: ["pipe", "pipe", "pipe"],
  });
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
      const waiting = pending.get(message.id);
      if (waiting) {
        pending.delete(message.id);
        clearTimeout(waiting.timer);
        waiting.resolve(message);
      }
    }
  });
  const request = (method, params) => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP request timed out: ${method}\n${stderr.join("")}`));
      }, 30000);
      pending.set(id, { resolve, timer });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  };
  const init = await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "oga-mcp-e2e", version: "1.0.0" },
  });
  assert.equal(init.result.protocolVersion, "2025-06-18");
  child.stdin.write(
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }) + "\n",
  );

  const exportedResponse = await request("tools/call", {
    name: "oga_export_whitebox",
    arguments: { output_path: "whitebox/model.zip" },
  });
  assert.ok(exportedResponse.result, JSON.stringify(exportedResponse));
  assert.equal(exportedResponse.result.isError, undefined, JSON.stringify(exportedResponse));
  const exported = JSON.parse(exportedResponse.result.content[0].text);
  assert.equal(exported.ok, true);
  const outputFile = path.join(mcpWorkspace, "whitebox", "model.zip");
  assert.equal(exported.path, outputFile);
  assert.equal(fs.statSync(outputFile).size, exported.bytes);
  assert.ok(exported.files.includes("white.png"));
  assert.ok(exported.files.includes("map.json"));
  assert.ok(exported.files.includes("game/navigation.json"));
  assert.ok(exported.files.includes("layers/floor.png"));

  const zip = await JSZip.loadAsync(fs.readFileSync(outputFile));
  const map = JSON.parse(await zip.file("map.json").async("string"));
  assert.equal(map.floors.length, 6);
  assert.equal(map.config.resolution, 512);
  assert.equal(map.config.azimuth, 32);
  assert.equal(map.config.height, 120);
  assert.ok(zip.file("game/walkable.png"));
  assert.ok(zip.file("game/collision.png"));
  assert.ok(zip.file("game/WallOverlay.gdshader"));
  assert.ok(zip.file("layers/outer_face.png"));
  fs.copyFileSync(outputFile, path.join(results, "mcp-whitebox.zip"));

  const after = await call("get_map");
  assert.equal(after.summary.floors, 6);
  const studioOpen = await page.locator("#studio").evaluate((el) => el.open);
  assert.equal(studioOpen, false);
  console.log(
    "MCP E2E passed: get/set layout, whitebox preview, stdio export and ZIP contents.",
  );
} finally {
  if (child && child.exitCode === null) child.kill();
  if (electronApp) await electronApp.close().catch(() => {});
  fs.rmSync(userData, { recursive: true, force: true });
  fs.rmSync(mcpWorkspace, { recursive: true, force: true });
}
