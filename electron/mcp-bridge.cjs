"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const MAX_REQUEST_BYTES = 8 * 1024 * 1024;

function reply(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store",
  });
  res.end(text);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_REQUEST_BYTES) {
        reject(new Error("Request body is too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Request body is not valid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Start the loopback-only bridge used by the stdio MCP server.
 *
 * The bridge is deliberately small: health + one authenticated RPC route.
 * Every launch gets a fresh random token, stored in a user-private file that
 * the MCP process reads. It is never exposed on a LAN interface.
 */
async function startMcpBridge({
  infoFile,
  call,
  host = "127.0.0.1",
  port = 0,
  logger,
}) {
  if (typeof call !== "function") throw new TypeError("call must be a function");
  if (!infoFile) throw new TypeError("infoFile is required");
  const token = crypto.randomBytes(32).toString("base64url");

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (req.method === "GET" && url.pathname === "/health") {
        reply(res, 200, { ok: true, name: "OpenGameAssetGenerator", version: 1 });
        return;
      }
      if (req.method !== "POST" || url.pathname !== "/call") {
        reply(res, 404, { ok: false, error: "Not found" });
        return;
      }
      const authorization = req.headers.authorization || "";
      const supplied = authorization.startsWith("Bearer ")
        ? authorization.slice("Bearer ".length)
        : "";
      if (!safeEqual(supplied, token)) {
        reply(res, 401, { ok: false, error: "Unauthorized" });
        return;
      }
      let payload;
      try {
        payload = await readJson(req);
      } catch (error) {
        reply(res, 400, { ok: false, error: error.message });
        return;
      }
      if (
        !payload ||
        typeof payload !== "object" ||
        typeof payload.operation !== "string" ||
        payload.operation.length > 64
      ) {
        reply(res, 400, { ok: false, error: "operation must be a string" });
        return;
      }
      const args =
        payload.args && typeof payload.args === "object" ? payload.args : {};
      try {
        const result = await call(payload.operation, args);
        reply(res, 200, { ok: true, result });
      } catch (error) {
        logger?.warn?.("[mcp] renderer call failed", error);
        reply(res, 500, {
          ok: false,
          error: error?.message || String(error),
        });
      }
    } catch (error) {
      logger?.warn?.("[mcp] bridge request failed", error);
      if (!res.headersSent) reply(res, 500, { ok: false, error: "Bridge error" });
      else res.end();
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  const url = `http://${host}:${address.port}`;
  const info = {
    version: 1,
    pid: process.pid,
    url,
    token,
    startedAt: new Date().toISOString(),
  };

  fs.mkdirSync(path.dirname(infoFile), { recursive: true });
  const temporary = `${infoFile}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(info), {
    encoding: "utf8",
    mode: 0o600,
  });
  fs.renameSync(temporary, infoFile);

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    try {
      const current = JSON.parse(fs.readFileSync(infoFile, "utf8"));
      if (current.token === token) fs.unlinkSync(infoFile);
    } catch {
      // A missing or replaced file is fine during shutdown.
    }
    await new Promise((resolve) => server.close(resolve));
  }

  return { url, port: address.port, token, close };
}

module.exports = { startMcpBridge };
