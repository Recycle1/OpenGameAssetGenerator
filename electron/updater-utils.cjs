"use strict";

const RELEASES_URL =
  "https://github.com/Recycle1/OpenGameAssetGenerator/releases";

function normalizeVersion(value) {
  return String(value ?? "")
    .trim()
    .replace(/^v/i, "");
}

function makeReleaseUrl(version) {
  const clean = normalizeVersion(version);
  if (!/^[0-9][0-9A-Za-z.+-]{0,63}$/.test(clean)) return RELEASES_URL;
  return `${RELEASES_URL}/tag/v${clean}`;
}

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&amp;/gi, "&");
}

/**
 * electron-updater may return a string, a list of release notes, or null.
 * GitHub release notes are Markdown/HTML, so turn them into plain text: the
 * renderer only ever sets this through textContent.
 */
function formatReleaseNotes(notes) {
  if (notes == null) return "";
  if (Array.isArray(notes)) {
    return notes
      .map((item) =>
        formatReleaseNotes(typeof item === "string" ? item : item?.note),
      )
      .filter(Boolean)
      .join("\n\n");
  }
  if (typeof notes === "object" && "note" in notes) {
    return formatReleaseNotes(notes.note);
  }
  return decodeEntities(
    String(notes)
      .replace(/<\s*br\s*\/?>/gi, "\n")
      .replace(/<\s*li(?:\s[^>]*)?>/gi, "• ")
      .replace(/<\s*\/\s*(?:p|div|li|h[1-6]|ul|ol|pre|blockquote)\s*>/gi, "\n")
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 12000);
}

function errorDetail(error) {
  if (error == null) return "";
  const value =
    typeof error === "string"
      ? error
      : error.stack || error.message || String(error);
  return String(value).replace(/\r\n?/g, "\n").slice(0, 2400);
}

function describeUpdateError(error) {
  const raw = errorDetail(error).toLowerCase();
  if (/sha512|checksum|signature|code sign/.test(raw)) {
    return "更新包完整性校验失败，已停止安装。请从 GitHub Releases 手动下载。";
  }
  if (/enospc|no space left|disk full/.test(raw)) {
    return "磁盘空间不足，无法下载或安装更新。";
  }
  if (
    /404|latest\.yml|no published versions|unable to find latest version|channel .*file not found/.test(
      raw,
    )
  ) {
    return "GitHub Releases 上还没有可用的更新，请确认正式版与 latest.yml 已发布。";
  }
  if (
    /eacces|eperm|access is denied|permission denied|operation not permitted/.test(
      raw,
    )
  ) {
    return "没有权限写入更新目录。请退出安全软件后重试，或从 GitHub Releases 手动安装。";
  }
  if (
    /enotfound|etimedout|econnrefused|econnreset|net::err|network|socket hang up|timed out|err_internet_disconnected/.test(
      raw,
    )
  ) {
    return "无法连接 GitHub Releases，请检查网络或系统代理后重试。";
  }
  if (/403|rate limit/.test(raw)) {
    return "GitHub 暂时限制了访问，请稍后重试。";
  }
  return "检查或下载更新时出现错误，请稍后重试。";
}

function clampPercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

module.exports = {
  RELEASES_URL,
  clampPercent,
  describeUpdateError,
  errorDetail,
  formatReleaseNotes,
  makeReleaseUrl,
  normalizeVersion,
};
