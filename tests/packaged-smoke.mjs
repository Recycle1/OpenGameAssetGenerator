import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const executable = process.env.OGA_E2E_EXECUTABLE
  ? path.resolve(process.env.OGA_E2E_EXECUTABLE)
  : path.join(root, "release", "win-unpacked", "场景生成器.exe");
const expectedVersion = process.env.OGA_E2E_EXPECTED_VERSION || "1.0.0";
assert.ok(fs.existsSync(executable), `packaged executable not found: ${executable}`);

const userData = fs.mkdtempSync(path.join(os.tmpdir(), "scene-generator-smoke-"));
const screenshots = path.join(root, "test-results");
fs.mkdirSync(screenshots, { recursive: true });
const env = {
  ...process.env,
  OGA_USER_DATA_DIR: userData,
  OGA_DISABLE_AUTO_UPDATE_CHECK: "1",
};
delete env.ELECTRON_RUN_AS_NODE;

let electronApp;
try {
  electronApp = await electron.launch({
    executablePath: executable,
    args: [],
    cwd: path.dirname(executable),
    env,
    timeout: 60000,
  });
  const page = await electronApp.firstWindow({ timeout: 60000 });
  await page.waitForLoadState("domcontentloaded");
  await page.waitForSelector("#app > header.app-header");

  const runtime = await electronApp.evaluate(({ app }) => ({
    isPackaged: app.isPackaged,
    version: app.getVersion(),
    name: app.getName(),
    userData: app.getPath("userData"),
  }));
  assert.equal(runtime.isPackaged, true);
  assert.equal(runtime.version, expectedVersion);
  assert.equal(runtime.name, "场景生成器");
  assert.equal(
    await page.locator("#updateButtonVersion").innerText(),
    `v${expectedVersion}`,
  );

  await page.screenshot({ path: path.join(screenshots, "packaged-app.png") });
  await page.locator("#updateButton").click();
  await page.waitForSelector("#updateDialog[open]");
  await page.waitForFunction(
    () => /更新没有完成|有新版本|已经是最新版本/.test(
      document.querySelector(".update-heading")?.textContent || "",
    ),
    null,
    { timeout: 45000 },
  );

  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("#updateDialog").open);
  await page.locator("#make").click();
  await page.waitForSelector("#studio[open]");
  await page.waitForFunction(() => document.querySelector("#info")?.textContent?.includes("px"));
  await page.locator("#back").click();
  console.log(
    `Packaged smoke passed: ${executable} (v${runtime.version}, packaged=${runtime.isPackaged}).`,
  );
} finally {
  if (electronApp) await electronApp.close().catch(() => {});
  fs.rmSync(userData, { recursive: true, force: true });
}
