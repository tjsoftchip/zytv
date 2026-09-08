/**
 * 媒体文件名解析纯逻辑（无 DB/网络依赖，便于单测）。
 * 来源：film/media 目录扫描两级聚合（原 film/media/index.ts → mediaScan.ts 内联，
 * 现集中于此）。parseFileName 由 scrape.ts 共用。
 */
import { extname } from 'node:path';

/**
 * 从文件名中提取影片名与年份
 * 支持形如 "阿凡达 (2009)"、"Avatar.2009.1080p"、"S01E01" 等命名
 */
export const parseFileName = (filePath: string): { name: string; year?: number } => {
  let base = filePath.split(/[\\/]/).pop() || filePath;
  base = base.replace(extname(base), '');

  const yearMatch = base.match(/[（(]\s*(19\d{2}|20\d{2})\s*[)）]|\.(19\d{2}|20\d{2})\./);
  let year: number | undefined;
  if (yearMatch) {
    year = Number.parseInt(yearMatch[1] || yearMatch[2], 10);
    // 点分年份（.2009.）移除后补回分隔点，保持后续质量后缀（依赖 '.' 前缀）可继续剥离；
    // 括号年份替换为空格即可
    base = base.replace(yearMatch[0], yearMatch[0].includes('.') ? '.' : ' ');
  }

  const seasonMatch = base.match(/S(\d{1,2})E(\d{1,3})/i);
  if (seasonMatch) {
    base = base.replace(seasonMatch[0], ' ');
  }

  // 去掉 分辨率/编码/压制组 等常见后缀标记
  const clean = base
    .replace(
      /\.(1080p|720p|2160p|4k|WEB-?DL|BluRay|Blu-ray|HDTV|HDR|DV|x26[45]|H\.26[45]|HEVC|AAC|DDP5\.1|DTS).*$/i,
      '',
    )
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return { name: clean || base, year };
};

/**
 * 剧集标记：文件名含 SxxExx / 第x集 / EPx 等才视为"剧的一集"，
 * 参与目录聚合为 tv 节目；否则按独立电影条目处理。
 * （裸 E01 / 纯数字序号靠 episodeStemOf 的尾部集号剥离兜底识别）
 */
export const EPISODE_PATTERN = /S\d{1,2}E\d{1,3}|第\s*\d{1,4}\s*[集话話]|EP\s*[-_.]?\d{1,4}/i;

export const isEpisodeFile = (filePath: string): boolean => {
  const base = filePath.split(/[\\/]/).pop() || '';
  return EPISODE_PATTERN.test(base);
};

/** 剥离文件名尾部的集号（E01 / 第3集 / EP02 / 纯数字 01 等），供聚合判断 */
export const stripTrailingEpisodeNo = (name: string): string => {
  const noChineseEp = name.replace(/\s*第\s*\d{1,4}\s*[集话話]\s*$/, ' ');
  // 先剥离尾部纯数字（含空格前缀），再剥离可能的 "e"（如 "Show E01" → "Show"）
  const noDigits = noChineseEp.replace(/\s*\d{1,4}\s*$/, ' ').trim();
  return noDigits.replace(/e\s*$/i, ' ').trim();
};

/**
 * 提取剧名主干：去掉集标记/年份/质量后缀与尾部集号。
 * 同目录 ≥2 个文件共享同一主干 → 视为同一部剧的集。
 */
export const episodeStemOf = (filePath: string): string => {
  const { name } = parseFileName(filePath);
  return stripTrailingEpisodeNo(name.replace(EPISODE_PATTERN, ' '))
    .replace(/\b(?:19\d{2}|20\d{2})\b/g, ' ')
    .replace(/[\s._-]+/g, ' ')
    .trim()
    .toLowerCase();
};

/** 自然排序（S01E02 < S01E10），供剧集内排序 */
export const naturalCompare = (a: string, b: string): number => {
  const chunk = /(\d+)|(\D+)/g;
  const ta = a.split('/').pop()?.split('\\').pop() || a;
  const tb = b.split('/').pop()?.split('\\').pop() || b;
  const ra = ta.match(chunk) || [];
  const rb = tb.match(chunk) || [];
  for (let i = 0; i < Math.max(ra.length, rb.length); i++) {
    const ca = ra[i] ?? '';
    const cb = rb[i] ?? '';
    if (ca === cb) continue;
    const na = Number.parseInt(ca, 10);
    const nb = Number.parseInt(cb, 10);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return ca < cb ? -1 : 1;
  }
  return 0;
};

/** 取目录名（剧集节目的 name 兜底） */
export const dirNameOf = (dir: string): string => {
  const seg = dir.replace(/[\\/]+$/, '').split(/[\\/]/);
  return seg.pop() || dir;
};
