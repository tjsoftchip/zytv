/**
 * 第三方源 URL 归一化工具（musicfree/userApi 共用）。
 *
 * 常见用户错误：粘贴 GitHub blob 页面链接（https://github.com/…/blob/… 返回
 * HTML 而非脚本内容），导致 JSON/JS 解析报 "Unexpected token '<'"。
 * 这里把 github.com 的 blob/raw 页面链接归一化为 raw.githubusercontent.com 直链。
 */

const GITHUB_BLOB_RXP = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/;

/** 归一化：github blob/raw 页 → raw.githubusercontent.com 直链；其余原样返回 */
export function normalizeSourceUrl(url: string): string {
  const match = GITHUB_BLOB_RXP.exec(url.trim());
  if (!match) return url.trim();
  const [, owner, repo, rest] = match;
  return `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`;
}
