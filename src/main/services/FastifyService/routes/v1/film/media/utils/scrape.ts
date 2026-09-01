import { extname } from 'node:path';

import { fileDelete } from '@main/utils/file';
import { isPositiveFiniteNumber, isStrEmpty } from '@shared/modules/validate';

import { fetchDoubanDetail, fetchDoubanSearch } from '../../rec/utils/douban';
import { nfoPathOf, readNfo, writeNfo } from './nfo';

export interface IScrapeResult {
  name: string;
  year?: number;
  type?: string;
  poster?: string;
  blurb?: string;
  score?: string;
  director?: string;
  actor?: string;
  content?: string;
  isScraped: boolean;
}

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
    base = base.replace(yearMatch[0], ' ');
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
 * 刮削影片元数据：
 * 1. 非 force 时优先读取视频同目录 .nfo（Kodi 约定），命中直接返回，不请求豆瓣
 * 2. 否则豆瓣（rexxar API，无需 key）刮削，成功后写入 .nfo 供下次复用
 * @param filePath 视频文件路径
 * @param force 强制重新刮削：忽略 nfo 缓存（删除旧 nfo 后重新豆瓣刮削）
 */
export const scrapeMedia = async (filePath: string, force: boolean = false): Promise<IScrapeResult> => {
  // force：先删旧 nfo，确保重新走豆瓣刮削；否则 nfo 缓存优先（离线可用且避免重复请求）
  if (force) {
    await fileDelete(nfoPathOf(filePath));
  } else {
    const cached = await readNfo(filePath);
    if (cached) return cached;
  }

  const { name, year } = parseFileName(filePath);

  if (isStrEmpty(name)) {
    return { name: name || filePath, isScraped: false };
  }

  try {
    // 年份可空：文件名无年份时不限制年份（fetchDoubanSearch 已支持可选年份模糊匹配）
    const search = await fetchDoubanSearch({ name, ...(isPositiveFiniteNumber(year) ? { year } : {}) });
    if (isStrEmpty(search?.vod_douban_id) || isStrEmpty(search?.vod_douban_type)) {
      return { name, year, isScraped: false };
    }

    const detail = await fetchDoubanDetail({
      id: search.vod_douban_id!,
      type: search.vod_douban_type!,
    });

    const result: IScrapeResult = {
      name: detail.vod_name || name,
      year: detail.vod_year || year,
      type: detail.type_name || '',
      poster: detail.vod_pic || '',
      blurb: detail.vod_blurb || '',
      score: detail.vod_score ? String(detail.vod_score) : '',
      director: detail.vod_director || '',
      actor: detail.vod_actor || '',
      content: detail.vod_content || '',
      isScraped: true,
    };

    // 刮削成功写入同目录 .nfo，下次扫描直接读缓存
    await writeNfo(filePath, result);

    return result;
  } catch {
    return { name, year, isScraped: false };
  }
};
