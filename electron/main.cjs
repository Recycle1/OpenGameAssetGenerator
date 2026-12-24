"use strict";

const fs = require("node:fs");
const path = require("node:path");
const util = require("node:util");
const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  shell,
} = require("electron");
const { autoUpdater } = require("electron-updater");
const { UpdateController } = require("./updater.cjs");
const { startMcpBridge } = require("./mcp-bridge.cjs");

const APP_ID = "com.recycle1.scenegenerator";
const APP_NAME = "场景生成器";
const DIST_INDEX = path.join(__dirname, "..", "dist", "index.html");

let mainWindow = null;
let controller = null;
let logger = null;
let mcpBridge = null;

app.setAppUserModelId(APP_ID);
app.setName(APP_NAME);
if (process.env.OGA_USER_DATA_DIR) {
  app.setPath("userData", path.resolve(process.env.OGA_USER_DATA_DIR));
}

function prepareLogFile(logFile) {
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    if (fs.statSync(logFile).size > 1024 * 1024) {
      fs.renameSync(logFile, `${logFile}.old`);
    }
  } catch {
    // No previous log file is the normal case.
  }
}

function createLogger(logFile) {
  prepareLogFile(logFile);
  const write = (level, args) => {
    const line = `[${new Date().toISOString()}] [${level}] ${util.format(...args)}\n`;
    try {
      fs.appendFileSync(logFile, line, "utf8");
    } catch {
      // Logging must never take the application down.
    }
    if (!app.isPackaged) {
      const method = level === "debug" ? "log" : level;
      console[method](...args);
    }
  };
  return {
    info: (...args) => write("info", args),
    warn: (...args) => write("warn", args),
    error: (...args) => write("error", args),
    debug: (...args) => write("debug", args),
  };
}

function isTrustedSender(event) {
  return Boolean(
    mainWindow &&
      !mainWindow.isDestroyed() &&
      event.sender === mainWindow.webContents,
  );
}

function registerIpc() {
  ipcMain.handle("updater:get-state", (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted update request");
    return controller.getState();
  });

  ipcMain.handle("updater:check", (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted update request");
    return controller.check({ automatic: false });
  });

  ipcMain.handle("updater:download", (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted update request");
    return controller.downloadUpdate();
  });

  ipcMain.handle("updater:install", (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted update request");
    return controller.install();
  });

  ipcMain.handle("updater:open-releases", (event, version) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted update request");
    const safeVersion =
      typeof version === "string" && version.length <= 64 ? version : null;
    return controller.openReleases(safeVersion);
  });
}

function broadcastState(state) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("updater:state", state);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1520,
    height: 960,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    backgroundColor: "#171b22",
    title: APP_NAME,
    icon: path.join(__dirname, "..", "build", "icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  mainWindow.removeMenu();
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url !== mainWindow?.webContents.getURL()) event.preventDefault();
  });

  void mainWindow.loadFile(DIST_INDEX);
  return mainWindow;
}

async function callRenderer(operation, args) {
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    mainWindow.webContents.isLoading()
  ) {
    throw new Error("场景生成器界面尚未就绪，请稍后重试");
  }
  const result = await mainWindow.webContents.executeJavaScript(
    `window.__ogaMcpBridge?.call(${JSON.stringify(operation)}, ${JSON.stringify(args)})`,
    true,
  );
  if (result === undefined) {
    throw new Error("场景生成器界面尚未加载 MCP 接口，请刷新页面或重启应用");
  }
  return result;
}

async function startBridge() {
  if (process.env.OGA_MCP_DISABLE === "1") return;
  try {
    const infoFile = path.join(app.getPath("userData"), "mcp-bridge.json");
    const configuredPort = Number(process.env.OGA_MCP_PORT);
    mcpBridge = await startMcpBridge({
      infoFile,
      call: callRenderer,
      port:
        Number.isInteger(configuredPort) &&
        configuredPort >= 0 &&
        configuredPort <= 65535
          ? configuredPort
          : 0,
      logger,
    });
    logger.info(`[mcp] bridge listening on ${mcpBridge.url}`);
  } catch (error) {
    // The editor must stay usable even if another local service blocks the
    // bridge port or the user-data folder is not writable.
    logger.warn("[mcp] bridge could not start", error);
  }
}

async function bootstrap() {
  Menu.setApplicationMenu(null);
  const userData = app.getPath("userData");
  logger = createLogger(path.join(userData, "logs", "update.log"));
  autoUpdater.logger = logger;

  const configuredDelay = Number(process.env.OGA_AUTO_CHECK_DELAY_MS);
  const automaticCheckDelay =
    Number.isFinite(configuredDelay) && configuredDelay >= 0
      ? configuredDelay
      : 1800;

  controller = new UpdateController({
    autoUpdater,
    app,
    shell,
    logger,
    now: () => Date.now(),
    forceDevelopmentUpdates: process.env.OGA_FORCE_DEV_UPDATER === "1",
    disableAutomaticCheck: process.env.OGA_DISABLE_AUTO_UPDATE_CHECK === "1",
    automaticCheckDelay,
    onState: broadcastState,
  });
  registerIpc();
  createWindow();
  await startBridge();

  // Every launch checks exactly once, shortly after the window opens.
  controller.scheduleAutomaticCheck();
  logger.info(
    `[app] started v${app.getVersion()} packaged=${app.isPackaged} electron=${process.versions.electron}`,
  );

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", () => {
    controller?.dispose();
    void mcpBridge?.close();
  });

  app.whenReady().then(bootstrap).catch((error) => {
    logger?.error("[app] bootstrap failed", error);
    dialog.showErrorBox(
      "场景生成器无法启动",
      `启动时遇到错误：\n${error?.message || String(error)}`,
    );
    app.quit();
  });
}
