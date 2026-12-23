"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const { UpdateController } = require("../electron/updater.cjs");
const {
  RELEASES_URL,
  describeUpdateError,
  formatReleaseNotes,
  makeReleaseUrl,
  normalizeVersion,
} = require("../electron/updater-utils.cjs");

class FakeUpdater extends EventEmitter {
  constructor() {
    super();
    this.calls = [];
    this.checkMode = "available";
    this.downloadError = null;
  }

  async checkForUpdates() {
    this.calls.push("check");
    this.emit("checking-for-update");
    if (this.checkMode === "emit-and-throw") {
      const error = new Error("net::ERR_INTERNET_DISCONNECTED");
      this.emit("error", error);
      throw error;
    }
    if (this.checkMode === "throw") {
      throw new Error("net::ERR_INTERNET_DISCONNECTED");
    }
    if (this.checkMode === "current") {
      this.emit("update-not-available", { version: "1.0.0" });
      return { updateInfo: { version: "1.0.0" } };
    }
    const info = {
      version: "1.3.0",
      releaseDate: "2026-12-23T12:00:00.000Z",
      releaseNotes: "<h3>修复</h3><ul><li>导出更稳定</li><li>支持更多贴图</li></ul>",
    };
    this.emit("update-available", info);
    return { updateInfo: info };
  }

  async downloadUpdate() {
    this.calls.push("download");
    if (this.downloadError) throw this.downloadError;
    this.emit("download-progress", {
      percent: 42.5,
      bytesPerSecond: 2048,
      transferred: 100,
      total: 200,
    });
    this.emit("update-downloaded", {
      version: "1.3.0",
      releaseDate: "2026-12-23T12:00:00.000Z",
      releaseNotes: "修复导出问题",
    });
    return ["C:\\updates\\installer.exe"];
  }

  quitAndInstall(silent, runAfter) {
    this.calls.push(["install", silent, runAfter]);
  }
}

function makeController(overrides = {}) {
  const updater = new FakeUpdater();
  const states = [];
  const app = { isPackaged: true, getVersion: () => "1.0.0" };
  const shell = {
    opened: [],
    async openExternal(url) {
      this.opened.push(url);
    },
  };
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const controller = new UpdateController({
    autoUpdater: updater,
    app,
    shell,
    logger,
    now: () => 1700000000000,
    scheduleInstall: (fn) => fn(),
    disableAutomaticCheck: true,
    onState: (state) => states.push(state),
    ...overrides,
  });
  return { controller, updater, states, app, shell };
}

test("release notes are converted to bounded plain text", () => {
  assert.equal(
    formatReleaseNotes("<h3>更新</h3><p>A &amp; B<br>下一行</p>"),
    "更新\nA & B\n下一行",
  );
  assert.equal(
    formatReleaseNotes([
      { version: "1.2.0", note: "<p>第一项</p>" },
      { version: "1.1.0", note: "<ul><li>第二项</li></ul>" },
    ]),
    "第一项\n\n• 第二项",
  );
  assert.equal(formatReleaseNotes(null), "");
  assert.ok(formatReleaseNotes("x".repeat(20000)).length <= 12000);
});

test("versions and release URLs are normalized safely", () => {
  assert.equal(normalizeVersion(" v1.2.3 "), "1.2.3");
  assert.equal(
    makeReleaseUrl("1.2.3"),
    "https://github.com/Recycle1/OpenGameAssetGenerator/releases/tag/v1.2.3",
  );
  assert.equal(makeReleaseUrl("../../evil"), RELEASES_URL);
  assert.equal(makeReleaseUrl("1.2.3?redirect=x"), RELEASES_URL);
});

test("updater errors get actionable, non-technical descriptions", () => {
  assert.match(describeUpdateError(new Error("HttpError: 404")), /还没有可用/);
  assert.match(
    describeUpdateError(new Error("net::ERR_INTERNET_DISCONNECTED")),
    /无法连接/,
  );
  assert.match(describeUpdateError(new Error("sha512 checksum mismatch")), /校验失败/);
  assert.match(describeUpdateError(new Error("ENOSPC: no space left")), /空间不足/);
});

test("development builds do not contact the update feed", async () => {
  const { controller, updater } = makeController({
    app: { isPackaged: false, getVersion: () => "1.0.0" },
  });
  const state = await controller.check();
  assert.equal(state.phase, "development");
  assert.deepEqual(updater.calls, []);

  const forced = makeController({
    app: { isPackaged: false, getVersion: () => "1.0.0" },
    forceDevelopmentUpdates: true,
  });
  assert.equal((await forced.controller.check()).phase, "available");
  assert.deepEqual(forced.updater.calls, ["check"]);
});

test("checking and downloading never install until the user confirms", async () => {
  const { controller, updater, states } = makeController();
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(updater.allowPrerelease, false);
  assert.equal(updater.allowDowngrade, false);

  const available = await controller.check();
  assert.equal(available.phase, "available");
  assert.equal(available.availableVersion, "1.3.0");
  assert.match(available.releaseNotes, /导出更稳定/);
  assert.equal(available.releaseUrl, makeReleaseUrl("1.3.0"));
  assert.equal(available.lastCheckedAt, 1700000000000);

  const downloaded = await controller.downloadUpdate();
  assert.equal(downloaded.phase, "downloaded");
  assert.deepEqual(updater.calls, ["check", "download"]);
  const phases = states.map((state) => state.phase);
  for (const expected of ["checking", "available", "downloading", "downloaded"]) {
    assert.ok(phases.includes(expected), `missing phase ${expected}: ${phases}`);
  }
  assert.ok(!phases.includes("installing"));
  const downloading = states
    .filter((state) => state.phase === "downloading")
    .at(-1);
  assert.equal(downloading.percent, 42.5);
  assert.equal(downloading.bytesPerSecond, 2048);
  assert.equal(states.at(-1).percent, 100);

  const accepted = await controller.install();
  assert.equal(accepted, true);
  assert.equal(controller.getState().phase, "installing");
  assert.deepEqual(updater.calls, [
    "check",
    "download",
    ["install", true, true],
  ]);
});

test("an up-to-date check reports its timestamp and keeps the current version", async () => {
  const { controller, updater } = makeController();
  updater.checkMode = "current";
  const state = await controller.check({ automatic: true });
  assert.equal(state.phase, "not-available");
  assert.equal(state.availableVersion, null);
  assert.equal(state.automatic, true);
  assert.equal(state.lastCheckedAt, 1700000000000);
  assert.equal(state.currentVersion, "1.0.0");
});

test("check failures are friendly and can be retried", async () => {
  const { controller, updater } = makeController();
  updater.checkMode = "throw";
  const failed = await controller.check();
  assert.equal(failed.phase, "error");
  assert.match(failed.error, /无法连接/);
  assert.match(failed.errorDetail, /ERR_INTERNET_DISCONNECTED/);

  updater.checkMode = "available";
  const retried = await controller.check();
  assert.equal(retried.phase, "available");
  assert.equal(retried.error, null);
  assert.equal(retried.availableVersion, "1.3.0");
});

test("the same emitted-and-rejected error is reported only once", async () => {
  const { controller, updater, states } = makeController();
  updater.checkMode = "emit-and-throw";
  const failed = await controller.check();
  assert.equal(failed.phase, "error");
  assert.equal(
    states.filter((state) => state.phase === "error").length,
    1,
    "electron-updater emits error and rejects for one failure",
  );
});

test("download failures keep the update available for a retry", async () => {
  const { controller, updater } = makeController();
  await controller.check();
  updater.downloadError = new Error("sha512 checksum mismatch");
  const failed = await controller.downloadUpdate();
  assert.equal(failed.phase, "error");
  assert.equal(failed.availableVersion, "1.3.0");
  assert.match(failed.error, /完整性校验失败/);
  assert.ok(!updater.calls.some((call) => Array.isArray(call)));

  updater.downloadError = null;
  const retried = await controller.downloadUpdate();
  assert.equal(retried.phase, "downloaded");
  assert.ok(!updater.calls.some((call) => Array.isArray(call)));

  const installed = await controller.install();
  assert.equal(installed, true);
  assert.equal(updater.calls.at(-1)[0], "install");
});

test("each launch performs one automatic check, and a manual check is not duplicated", async () => {
  const { controller, updater } = makeController({
    disableAutomaticCheck: false,
    automaticCheckDelay: 10,
  });
  assert.equal(controller.scheduleAutomaticCheck(), true);
  assert.equal(controller.scheduleAutomaticCheck(), false);
  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.deepEqual(updater.calls, ["check"]);

  assert.equal(controller.scheduleAutomaticCheck(), false);
  await controller.check({ automatic: false });
  assert.deepEqual(updater.calls, ["check", "check"]);

  const manualFirst = makeController({
    disableAutomaticCheck: false,
    automaticCheckDelay: 10,
  });
  manualFirst.controller.scheduleAutomaticCheck();
  await manualFirst.controller.check({ automatic: false });
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.deepEqual(manualFirst.updater.calls, ["check"]);
});

test("dispose cancels a pending automatic check", async () => {
  const { controller, updater } = makeController({
    disableAutomaticCheck: false,
    automaticCheckDelay: 10,
  });
  assert.equal(controller.scheduleAutomaticCheck(), true);
  controller.dispose();
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.deepEqual(updater.calls, []);
  assert.equal(updater.listenerCount("update-available"), 0);
});

test("development and unpackaged builds do not schedule automatic checks", async () => {
  const development = makeController({
    app: { isPackaged: false, getVersion: () => "1.0.0" },
    disableAutomaticCheck: false,
  });
  assert.equal(development.controller.scheduleAutomaticCheck(), false);
  const disabled = makeController({ disableAutomaticCheck: true });
  assert.equal(disabled.controller.scheduleAutomaticCheck(), false);
});

test("release links only open official GitHub pages", async () => {
  const { controller, shell } = makeController();
  assert.equal(await controller.openReleases(), RELEASES_URL);
  assert.equal(await controller.openReleases("2.4.0"), makeReleaseUrl("2.4.0"));
  assert.equal(
    await controller.openReleases("../../attacker.example"),
    RELEASES_URL,
  );
  assert.deepEqual(shell.opened, [
    RELEASES_URL,
    makeReleaseUrl("2.4.0"),
    RELEASES_URL,
  ]);
});
