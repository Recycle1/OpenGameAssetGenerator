"use strict";

const {
  RELEASES_URL,
  clampPercent,
  describeUpdateError,
  errorDetail,
  formatReleaseNotes,
  makeReleaseUrl,
  normalizeVersion,
} = require("./updater-utils.cjs");

const ACTIVE_PHASES = new Set(["checking", "downloading", "installing"]);

class UpdateController {
  constructor({
    autoUpdater,
    app,
    shell,
    logger = console,
    currentVersion = app.getVersion(),
    now = () => Date.now(),
    scheduleInstall = (fn, delay) => setTimeout(fn, delay),
    forceDevelopmentUpdates = false,
    disableAutomaticCheck = false,
    automaticCheckDelay = 1800,
    onState = () => {},
  }) {
    this.autoUpdater = autoUpdater;
    this.app = app;
    this.shell = shell;
    this.logger = logger;
    this.now = now;
    this.scheduleInstall = scheduleInstall;
    this.forceDevelopmentUpdates = forceDevelopmentUpdates;
    this.disableAutomaticCheck = disableAutomaticCheck;
    this.automaticCheckDelay = automaticCheckDelay;
    this.onState = onState;
    this._automatic = false;
    this._hasChecked = false;
    this._autoCheckTimer = null;
    this._disposed = false;
    this._boundEvents = [];
    this._state = Object.freeze({
      phase: "idle",
      currentVersion,
      availableVersion: null,
      releaseNotes: "",
      releaseDate: null,
      releaseUrl: RELEASES_URL,
      percent: 0,
      bytesPerSecond: 0,
      transferred: 0,
      total: 0,
      error: null,
      errorDetail: null,
      automatic: false,
      lastCheckedAt: null,
    });

    this.autoUpdater.autoDownload = false;
    // An update is never installed unless the user explicitly confirms it.
    this.autoUpdater.autoInstallOnAppQuit = false;
    this.autoUpdater.allowPrerelease = false;
    this.autoUpdater.allowDowngrade = false;
    this._bind();
  }

  getState() {
    return this._state;
  }

  _set(patch) {
    this._state = Object.freeze({ ...this._state, ...patch });
    try {
      this.onState(this._state);
    } catch (error) {
      this.logger.warn("[updater] state listener failed", error);
    }
  }

  _listen(event, listener) {
    this.autoUpdater.on(event, listener);
    this._boundEvents.push([event, listener]);
  }

  _bind() {
    this._listen("checking-for-update", () => {
      if (this._state.phase !== "downloading") {
        this._set({
          phase: "checking",
          error: null,
          errorDetail: null,
          automatic: this._automatic,
        });
      }
    });

    this._listen("update-available", (info) => {
      if (this._state.phase === "downloading" || this._state.phase === "installing") {
        return;
      }
      const version = normalizeVersion(info?.version);
      this._set({
        phase: "available",
        availableVersion: version || null,
        releaseNotes: formatReleaseNotes(info?.releaseNotes),
        releaseDate: info?.releaseDate ?? null,
        releaseUrl: makeReleaseUrl(version),
        error: null,
        errorDetail: null,
        automatic: this._automatic,
        lastCheckedAt: this.now(),
        percent: 0,
        bytesPerSecond: 0,
        transferred: 0,
        total: 0,
      });
      this.logger.info(`[updater] update available: ${version || "unknown"}`);
    });

    this._listen("update-not-available", () => {
      if (this._state.phase === "downloading" || this._state.phase === "installing") {
        return;
      }
      this._set({
        phase: "not-available",
        availableVersion: null,
        releaseNotes: "",
        releaseDate: null,
        releaseUrl: RELEASES_URL,
        error: null,
        errorDetail: null,
        automatic: this._automatic,
        lastCheckedAt: this.now(),
        percent: 0,
        bytesPerSecond: 0,
        transferred: 0,
        total: 0,
      });
      this.logger.info("[updater] already up to date");
    });

    this._listen("download-progress", (progress) => {
      if (this._state.phase !== "downloading") return;
      this._set({
        percent: clampPercent(progress?.percent),
        bytesPerSecond: Math.max(0, Number(progress?.bytesPerSecond) || 0),
        transferred: Math.max(0, Number(progress?.transferred) || 0),
        total: Math.max(0, Number(progress?.total) || 0),
      });
    });

    this._listen("update-downloaded", (info) => {
      const version = normalizeVersion(info?.version);
      this._set({
        phase: "downloaded",
        availableVersion: version || this._state.availableVersion,
        releaseNotes:
          formatReleaseNotes(info?.releaseNotes) || this._state.releaseNotes,
        releaseDate: info?.releaseDate ?? this._state.releaseDate,
        releaseUrl: makeReleaseUrl(version || this._state.availableVersion),
        percent: 100,
        error: null,
        errorDetail: null,
      });
      this.logger.info(
        `[updater] downloaded ${version || this._state.availableVersion || "update"}; waiting for user confirmation`,
      );
    });

    this._listen("error", (error) => {
      this._handleError(error);
    });
  }

  _handleError(error) {
    const detail = errorDetail(error);
    const message = describeUpdateError(error);
    // electron-updater emits an error event and rejects the check/download
    // promise for the same failure. Render and log it once.
    if (
      this._state.phase === "error" &&
      this._state.error === message &&
      this._state.errorDetail === (detail || null)
    ) {
      return;
    }
    this.logger.error(`[updater] ${message}\n${detail}`);
    this._set({
      phase: "error",
      automatic: this._automatic,
      error: message,
      errorDetail: detail || null,
      lastCheckedAt: this.now(),
      bytesPerSecond: 0,
    });
  }

  async check({ automatic = false } = {}) {
    if (this._disposed) return this._state;
    this._hasChecked = true;
    if (!this.app.isPackaged && !this.forceDevelopmentUpdates) {
      this._automatic = false;
      this._set({
        phase: "development",
        automatic: false,
        error: null,
        errorDetail: null,
        availableVersion: null,
        releaseNotes: "",
        percent: 0,
        bytesPerSecond: 0,
      });
      return this._state;
    }

    if (ACTIVE_PHASES.has(this._state.phase)) {
      return this._state;
    }
    // A downloaded installer is staged and is never installed implicitly.
    if (this._state.phase === "downloaded") return this._state;

    this._automatic = automatic;
    this._set({
      phase: "checking",
      automatic,
      availableVersion: null,
      releaseNotes: "",
      releaseDate: null,
      releaseUrl: RELEASES_URL,
      error: null,
      errorDetail: null,
      percent: 0,
      bytesPerSecond: 0,
      transferred: 0,
      total: 0,
      lastCheckedAt: null,
    });
    try {
      await this.autoUpdater.checkForUpdates();
    } catch (error) {
      this._handleError(error);
    }
    return this._state;
  }

  async downloadUpdate() {
    if (this._disposed) return this._state;
    if (
      this._state.phase === "downloaded" ||
      this._state.phase === "downloading" ||
      this._state.phase === "installing"
    ) {
      return this._state;
    }
    // The last check failed, so there is nothing to retry downloading yet.
    if (!this._state.availableVersion) return this.check();

    this._set({
      phase: "downloading",
      error: null,
      errorDetail: null,
      percent: 0,
      bytesPerSecond: 0,
      transferred: 0,
      total: 0,
    });
    try {
      await this.autoUpdater.downloadUpdate();
    } catch (error) {
      this._handleError(error);
    }
    return this._state;
  }

  async install() {
    if (this._disposed || this._state.phase !== "downloaded") return false;
    this._set({ phase: "installing", error: null, errorDetail: null });
    this.logger.info(
      `[updater] user confirmed install of ${this._state.availableVersion || "update"}; restarting`,
    );
    this.scheduleInstall(() => {
      try {
        // The installer is only invoked from install(), after explicit consent.
        this.autoUpdater.quitAndInstall(true, true);
      } catch (error) {
        this._handleError(error);
      }
    }, 250);
    return true;
  }

  scheduleAutomaticCheck() {
    if (
      this.disableAutomaticCheck ||
      !this.app.isPackaged ||
      this._disposed ||
      this._hasChecked ||
      this._autoCheckTimer
    ) {
      return false;
    }
    this._autoCheckTimer = setTimeout(() => {
      this._autoCheckTimer = null;
      // A manual check before the timer fires counts as this launch's check.
      if (!this._hasChecked) void this.check({ automatic: true });
    }, this.automaticCheckDelay);
    this._autoCheckTimer.unref?.();
    return true;
  }

  async openReleases(version) {
    const url =
      version == null || version === "" ? RELEASES_URL : makeReleaseUrl(version);
    await this.shell.openExternal(url);
    return url;
  }

  dispose() {
    this._disposed = true;
    if (this._autoCheckTimer) clearTimeout(this._autoCheckTimer);
    this._autoCheckTimer = null;
    for (const [event, listener] of this._boundEvents) {
      this.autoUpdater.removeListener(event, listener);
    }
    this._boundEvents = [];
  }
}

module.exports = { UpdateController };
