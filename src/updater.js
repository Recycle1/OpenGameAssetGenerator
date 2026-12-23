import "./updater.css";

const PHASE_LABELS = {
  idle: "检测更新",
  development: "检测更新",
  checking: "正在检测…",
  available: "有新版本",
  downloading: "正在下载",
  downloaded: "新版本已下载",
  installing: "正在安装…",
  error: "检测更新",
  "not-available": "已是最新",
};

function makeElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  const amount = bytes / 1024 ** index;
  return `${amount >= 100 || index === 0 ? amount.toFixed(0) : amount.toFixed(1)} ${units[index]}`;
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function versionLabel(version) {
  return `v${String(version || "0.0.0").replace(/^v/i, "")}`;
}

function button(label, className, action, disabled = false) {
  const node = makeElement("button", className, label);
  node.type = "button";
  node.disabled = disabled;
  node.addEventListener("click", action);
  return node;
}

function addOrb(parent, kind = "") {
  const orb = makeElement("div", `update-orb ${kind}`.trim());
  orb.setAttribute("aria-hidden", "true");
  orb.append(makeElement("span", "update-orb-core"));
  parent.append(orb);
}

function addHeading(parent, title, detail) {
  parent.append(makeElement("h3", "update-heading", title));
  if (detail) parent.append(makeElement("p", "update-detail", detail));
}

function addVersionTrack(parent, state) {
  const track = makeElement("div", "update-version-track");
  const current = makeElement("span", "update-version-chip");
  current.append(
    makeElement("small", "", "当前版本"),
    makeElement("b", "", versionLabel(state.currentVersion)),
  );
  const arrow = makeElement("span", "update-version-arrow", "→");
  arrow.setAttribute("aria-hidden", "true");
  const next = makeElement("span", "update-version-chip is-new");
  next.append(
    makeElement("small", "", "新版本"),
    makeElement("b", "", versionLabel(state.availableVersion)),
  );
  track.append(current, arrow, next);
  parent.append(track);
}

function addNotes(parent, state) {
  parent.append(makeElement("h4", "update-notes-title", "本次更新"));
  const notes = makeElement("div", "update-release-notes");
  notes.textContent = state.releaseNotes || "本次发布没有附加更新说明。";
  notes.tabIndex = 0;
  parent.append(notes);
}

function addDetails(parent, detail) {
  if (!detail) return;
  const details = makeElement("details", "update-technical");
  details.append(makeElement("summary", "", "技术信息"));
  const pre = makeElement("pre", "", detail);
  pre.tabIndex = 0;
  details.append(pre);
  parent.append(details);
}

export function initUpdaterUi() {
  const api = window.assetUpdater;
  if (!api) return false;
  const header = document.querySelector("#app > header");
  if (!header) return false;

  header.className = "app-header";
  header.innerHTML = `
    <div class="app-brand">
      <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      <span class="brand-copy">
        <strong>Game Asset Generator</strong>
        <small>地图资产编辑器</small>
      </span>
    </div>
    <div class="app-header-spacer"></div>
    <button id="updateButton" class="update-button" type="button" aria-haspopup="dialog" aria-controls="updateDialog">
      <span class="update-indicator" aria-hidden="true"></span>
      <span id="updateButtonLabel">检测更新</span>
      <span id="updateButtonVersion" class="update-button-version"></span>
    </button>
  `;

  document.body.insertAdjacentHTML(
    "beforeend",
    `<dialog id="updateDialog" class="update-dialog" aria-labelledby="updateDialogTitle">
      <div class="update-shell">
        <div class="update-header">
          <div>
            <div class="update-eyebrow"><span></span>GITHUB RELEASES</div>
            <h2 id="updateDialogTitle">应用更新</h2>
            <p>每次启动自动检测一次；发现新版本后，由你决定是否下载和安装。</p>
          </div>
          <button id="updateClose" class="update-close" type="button" aria-label="关闭更新窗口">×</button>
        </div>
        <div id="updateContent" class="update-content" aria-live="polite"></div>
        <div class="update-footer">
          <span class="update-footer-note">只有点击确认后才会下载和安装</span>
          <div class="update-footer-links">
            <button id="updateReleasesLink" class="update-text-button" type="button">GitHub Releases ↗</button>
            <span class="update-footer-dot">·</span>
            <span id="updateCurrentVersion"></span>
          </div>
        </div>
      </div>
    </dialog>
    <div id="updateNotice" class="update-notice" role="status" aria-live="polite" hidden>
      <span class="update-notice-mark" aria-hidden="true"></span>
      <div class="update-notice-copy">
        <b id="updateNoticeTitle"></b>
        <small id="updateNoticeDetail"></small>
      </div>
      <button id="updateNoticeView" class="update-notice-view" type="button">查看更新</button>
      <button id="updateNoticeClose" class="update-notice-close" type="button" aria-label="关闭更新提示">×</button>
    </div>`,
  );

  const ui = {
    button: document.querySelector("#updateButton"),
    buttonLabel: document.querySelector("#updateButtonLabel"),
    buttonVersion: document.querySelector("#updateButtonVersion"),
    dialog: document.querySelector("#updateDialog"),
    content: document.querySelector("#updateContent"),
    close: document.querySelector("#updateClose"),
    releases: document.querySelector("#updateReleasesLink"),
    currentVersion: document.querySelector("#updateCurrentVersion"),
    notice: document.querySelector("#updateNotice"),
    noticeTitle: document.querySelector("#updateNoticeTitle"),
    noticeDetail: document.querySelector("#updateNoticeDetail"),
    noticeView: document.querySelector("#updateNoticeView"),
    noticeClose: document.querySelector("#updateNoticeClose"),
  };

  let state = {
    phase: "idle",
    currentVersion: "0.0.0",
    availableVersion: null,
    releaseNotes: "",
    releaseDate: null,
    percent: 0,
    bytesPerSecond: 0,
    transferred: 0,
    total: 0,
    error: null,
    errorDetail: null,
    automatic: false,
    lastCheckedAt: null,
  };
  let lastRenderedPhase = "idle";
  let noticeDismissedVersion = null;

  function hideNotice() {
    ui.notice.hidden = true;
  }

  function showNotice(version) {
    ui.noticeTitle.textContent = `有新版本 ${versionLabel(version)}`;
    ui.noticeDetail.textContent = "点击查看更新说明，是否下载和安装由你决定。";
    ui.notice.hidden = false;
  }

  async function invoke(action) {
    try {
      const next = await action();
      if (next && typeof next === "object" && "phase" in next) render(next);
    } catch (error) {
      state = {
        ...state,
        phase: "error",
        error: "无法与更新服务通信，请重启应用后重试。",
        errorDetail: error?.message || String(error),
      };
      render();
    }
  }

  function openDialog() {
    hideNotice();
    if (!ui.dialog.open) ui.dialog.showModal();
    renderContent();
  }

  function renderHeader() {
    let label = PHASE_LABELS[state.phase] || PHASE_LABELS.idle;
    if (state.phase === "downloading") {
      label = `下载中 ${Math.round(Number(state.percent) || 0)}%`;
    }
    let tone = "";
    if (state.phase === "available") {
      tone = "is-available";
      label = "有新版本";
    } else if (state.phase === "downloaded") {
      tone = "is-ready";
      label = "新版本已下载";
    } else if (state.phase === "checking" || state.phase === "downloading" || state.phase === "installing") {
      tone = "is-busy";
    } else if (state.phase === "error") {
      tone = state.automatic ? "" : "is-error";
    } else if (state.phase === "not-available") {
      tone = "is-current";
    }
    ui.button.dataset.tone = tone;
    ui.button.classList.toggle("is-pulsing", state.phase === "available" || state.phase === "downloaded");
    ui.buttonLabel.textContent = label;
    ui.buttonVersion.textContent =
      state.phase === "available" ||
      state.phase === "downloaded" ||
      state.phase === "downloading" ||
      state.phase === "installing"
        ? versionLabel(state.availableVersion)
        : versionLabel(state.currentVersion);
    ui.button.setAttribute(
      "aria-label",
      `${label}，当前版本 ${versionLabel(state.currentVersion)}`,
    );
    ui.currentVersion.textContent = `当前版本 ${versionLabel(state.currentVersion)}`;
  }

  function actionRow(...nodes) {
    const row = makeElement("div", "update-actions");
    row.append(...nodes);
    return row;
  }

  function renderContent() {
    const content = ui.content;
    content.replaceChildren();
    const phase = state.phase;

    if (phase === "checking") {
      addOrb(content, "is-spinning");
      addHeading(content, "正在检测更新…", "正在读取 GitHub Releases 的最新正式版本。");
      return;
    }

    if (phase === "development") {
      addOrb(content, "is-dev");
      addHeading(
        content,
        "当前是开发预览版",
        "应用内更新只在安装后的 exe 中启用。安装版每次启动会自动检测一次，有新版本时会显示提示。",
      );
      content.append(
        actionRow(
          button("打开发行版页面", "update-secondary", () => {
            void invoke(() => api.openReleases());
          }),
        ),
      );
      return;
    }

    if (phase === "available") {
      addOrb(content, "is-available");
      addHeading(
        content,
        `有新版本 ${versionLabel(state.availableVersion)}`,
        [formatDate(state.releaseDate), "是否下载和安装由你决定。"].filter(Boolean).join(" · "),
      );
      addVersionTrack(content, state);
      addNotes(content, state);
      content.append(
        actionRow(
          button("下载更新", "update-primary", () => {
            if (state.phase === "available") {
              state = { ...state, phase: "downloading", percent: 0 };
              render();
              void invoke(() => api.downloadUpdate());
            }
          }),
          button("稍后提醒", "update-secondary", () => ui.dialog.close()),
        ),
      );
      content.append(
        makeElement(
          "p",
          "update-hint",
          "检测到新版本只会在标题栏和这里提示，不会在后台下载或安装。",
        ),
      );
      return;
    }

    if (phase === "downloading") {
      addOrb(content, "is-spinning");
      addHeading(
        content,
        `正在下载 ${versionLabel(state.availableVersion)}`,
        "下载完成后会停在这里，只有再次点击「立即重启并安装」才会安装新版本。你可以关闭此窗口，下载会在后台继续。",
      );
      const percent = Math.max(0, Math.min(100, Number(state.percent) || 0));
      const progress = makeElement("div", "update-progress");
      progress.setAttribute("role", "progressbar");
      progress.setAttribute("aria-label", "更新下载进度");
      progress.setAttribute("aria-valuemin", "0");
      progress.setAttribute("aria-valuemax", "100");
      progress.setAttribute("aria-valuenow", String(Math.round(percent)));
      const fill = makeElement("div", "update-progress-fill");
      fill.style.width = `${percent}%`;
      progress.append(fill);
      content.append(progress);
      const stats = makeElement("div", "update-progress-stats");
      const transferredText =
        state.total > 0
          ? `${formatBytes(state.transferred)} / ${formatBytes(state.total)}`
          : "";
      stats.append(
        makeElement("b", "", `${percent.toFixed(percent < 10 ? 1 : 0)}%`),
        makeElement("span", "", transferredText),
        makeElement(
          "span",
          "",
          state.bytesPerSecond > 0 ? `${formatBytes(state.bytesPerSecond)}/s` : "",
        ),
      );
      content.append(stats);
      content.append(
        actionRow(
          button("正在下载…", "update-primary", () => {}, true),
          button("转到后台", "update-secondary", () => ui.dialog.close()),
        ),
      );
      return;
    }

    if (phase === "downloaded") {
      addOrb(content, "is-ready");
      addHeading(
        content,
        `新版本 ${versionLabel(state.availableVersion)} 已下载`,
        "更新包已下载并通过完整性校验。只有点击下方按钮，应用才会关闭并安装新版本。",
      );
      addVersionTrack(content, state);
      content.append(
        actionRow(
          button("立即重启并安装", "update-primary", () => {
            state = { ...state, phase: "installing" };
            render();
            void invoke(() => api.install());
          }),
          button("暂不安装", "update-secondary", () => ui.dialog.close()),
        ),
      );
      content.append(
        makeElement(
          "p",
          "update-hint",
          "现在关闭应用不会安装这次更新；下次打开仍会重新检测。",
        ),
      );
      return;
    }

    if (phase === "installing") {
      addOrb(content, "is-spinning");
      addHeading(
        content,
        "正在安装新版本",
        `你已确认安装。应用即将关闭，安装程序完成替换后会自动打开 ${versionLabel(state.availableVersion)}。`,
      );
      addVersionTrack(content, state);
      content.append(
        makeElement(
          "p",
          "update-hint",
          "请稍候，不要同时手动启动应用。",
        ),
      );
      return;
    }

    if (phase === "error") {
      addOrb(content, "is-error");
      addHeading(content, "更新没有完成", state.error || "检测更新时出现错误。");
      const hasUpdate = Boolean(state.availableVersion);
      if (hasUpdate) addVersionTrack(content, state);
      addDetails(content, state.errorDetail);
      content.append(
        actionRow(
          button(hasUpdate ? "重试下载" : "重试检测", "update-primary", () => {
            if (state.phase !== "error") return;
            if (hasUpdate) {
              state = { ...state, phase: "downloading", percent: 0 };
              render();
              void invoke(() => api.downloadUpdate());
            } else {
              state = { ...state, phase: "checking" };
              render();
              void invoke(() => api.check());
            }
          }),
          button("打开发行版页面", "update-secondary", () => {
            void invoke(() => api.openReleases(state.availableVersion));
          }),
        ),
      );
      return;
    }

    if (phase === "not-available") {
      addOrb(content, "is-current");
      addHeading(
        content,
        "已经是最新版本",
        state.lastCheckedAt
          ? `当前 ${versionLabel(state.currentVersion)} 已是最新 · 上次检查 ${formatDate(state.lastCheckedAt)}`
          : `当前 ${versionLabel(state.currentVersion)} 已是最新。`,
      );
      content.append(
        actionRow(
          button("再次检测", "update-primary", () => {
            if (state.phase === "not-available") {
              state = { ...state, phase: "checking" };
              render();
              void invoke(() => api.check());
            }
          }),
          button("查看发行记录", "update-secondary", () => {
            void invoke(() => api.openReleases());
          }),
        ),
      );
      return;
    }

    addOrb(content, "is-idle");
    addHeading(
      content,
      "检测场景生成器更新",
      "每次打开应用会自动检测一次；有新版本时会显示提示，由你决定是否下载和安装。",
    );
    content.append(
      actionRow(
        button("检测更新", "update-primary", () => {
          if (state.phase === "idle") {
            state = { ...state, phase: "checking" };
            render();
            void invoke(() => api.check());
          }
        }),
        button("查看发行记录", "update-secondary", () => {
          void invoke(() => api.openReleases());
        }),
      ),
    );
  }

  function render(next) {
    if (next && typeof next === "object") {
      const previousPhase = lastRenderedPhase;
      state = { ...state, ...next };
      lastRenderedPhase = state.phase;
      if (state.phase !== "available" || !state.availableVersion) {
        hideNotice();
      } else if (
        !ui.dialog.open &&
        previousPhase !== "available" &&
        noticeDismissedVersion !== state.availableVersion
      ) {
        showNotice(state.availableVersion);
      }
    }
    renderHeader();
    if (ui.dialog.open) renderContent();
  }

  ui.button.addEventListener("click", () => {
    const shouldCheck =
      !state.availableVersion &&
      ["idle", "not-available", "error", "development"].includes(state.phase);
    openDialog();
    if (shouldCheck) {
      state = { ...state, phase: "checking" };
      lastRenderedPhase = "checking";
      render();
      void invoke(() => api.check());
    }
  });
  ui.close.addEventListener("click", () => ui.dialog.close());
  ui.dialog.addEventListener("click", (event) => {
    if (event.target === ui.dialog) ui.dialog.close();
  });
  ui.dialog.addEventListener("close", () => {
    hideNotice();
    if (state.phase === "available" && state.availableVersion) {
      noticeDismissedVersion = state.availableVersion;
    }
  });
  ui.noticeView.addEventListener("click", openDialog);
  ui.noticeClose.addEventListener("click", () => {
    noticeDismissedVersion = state.availableVersion;
    hideNotice();
  });
  ui.releases.addEventListener("click", () => {
    void invoke(() => api.openReleases(state.availableVersion || null));
  });
  api.onState(render);
  void invoke(() => api.getState());
  return true;
}
