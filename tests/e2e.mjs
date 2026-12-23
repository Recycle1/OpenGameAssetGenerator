import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "scene-generator-e2e-"));
const screenshots = path.join(root, "test-results");
fs.mkdirSync(screenshots, { recursive: true });

const env = { ...process.env, OGA_USER_DATA_DIR: userData };
delete env.ELECTRON_RUN_AS_NODE;
env.OGA_DISABLE_AUTO_UPDATE_CHECK = "1";

let electronApp;
try {
  electronApp = await electron.launch({
    args: [root],
    cwd: root,
    env,
    timeout: 60000,
  });
  const page = await electronApp.firstWindow({ timeout: 60000 });
  await page.waitForLoadState("domcontentloaded");
  await page.waitForSelector("#app > header.app-header", { timeout: 30000 });

  assert.match(await page.title(), /场景生成器/);
  assert.equal(await page.locator(".brand-copy strong").innerText(), "Game Asset Generator");
  assert.equal(await page.locator("#updateButtonVersion").innerText(), "v1.0.0");
  assert.equal(await page.locator("#updateButtonLabel").innerText(), "检测更新");
  assert.ok(await page.locator("#view canvas").count());
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(screenshots, "app.png") });

  await page.locator("#updateButton").click();
  await page.waitForSelector("#updateDialog[open]");
  await page.waitForFunction(
    () => document.querySelector(".update-heading")?.textContent?.includes("开发预览版"),
  );
  assert.match(await page.locator(".update-heading").innerText(), /开发预览版/);
  assert.equal(await page.locator("#autoCheck").count(), 0);
  assert.match(await page.locator(".update-footer-note").innerText(), /点击确认/);
  await page.locator("#updateDialog").screenshot({
    path: path.join(screenshots, "update-dialog.png"),
  });

  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("#updateDialog").open);

  await page.locator("#make").click();
  await page.waitForSelector("#studio[open]");
  await page.waitForFunction(() => document.querySelector("#info")?.textContent?.includes("px"));
  const info = await page.locator("#info").innerText();
  assert.match(info, /px/);
  assert.match(info, /张已匹配/);
  await page.waitForTimeout(300);
  const studioShot = path.join(screenshots, "studio.png");
  await page.screenshot({ path: studioShot });
  assert.ok(fs.statSync(studioShot).size > 20000, "studio screenshot is unexpectedly empty");

  await page.locator("#back").click();
  await page.waitForFunction(() => !document.querySelector("#studio").open);
  console.log("Desktop E2E passed: window, manual update check, explicit-update UI, WebGL studio.");
} finally {
  if (electronApp) await electronApp.close().catch(() => {});
  fs.rmSync(userData, { recursive: true, force: true });
}
