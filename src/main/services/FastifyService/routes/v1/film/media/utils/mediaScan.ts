/**
 * 本地媒体目录扫描核心（自 routes/v1/film/media/index.ts 抽出，film/media 与 library 路由共用）。
 *
 * 算法语义与原实现完全一致（M1 收口：library 源扫描 = 源 id 作 siteId + 源目录）+ force：
 * 1) 递归收集视频文件（跳过隐藏目录/node_modules，深度 ≤6）
 * 2) Kodi 式两级聚合：同目录 ≥2 个"集标记"文件（或共享剧名主干）→ tv 节目 + episode 集；
 *    其余单文件 = movie 条目
 * 3) 刮削：非 force 时优先 .nfo 缓存（见 utils/scrape.ts），否则豆瓣刮削并写 .nfo
 * 4) 清理：本次扫描根目录下已失效的 movie/episode/tv（目录不再是剧集时整剧删除）
 */
import { extname } from 'node:path';

import { dbService } from '@main/services/DbService';
import { readDirFaster } from '@main/utils/file';
import { isArrayEmpty, isStrEmpty } from '@shared/modules/validate';
import type { IModels } from '@shared/types/db';
import { randomUUID } from '@zy/crypto';

import { dirNameOf, episodeStemOf, isEpisodeFile, naturalCompare, parseFileName } from './parse';
import { scrapeMedia } from './scrape';

const VIDEO_EXTENSIONS = [
  '.mp4',
  '.mkv',
  '.avi',
  '.mov',
  '.wmv',
  '.flv',
  '.webm',
  '.m4v',
  '.rmvb',
  '.rm',
  '.mpg',
  '.mpeg',
  '.ts',
  '.m2ts',
  '.3gp',
  '.ogv',
  '.asf',
];

/** 判断两个目录字符串是否同前缀归属（清理用，杜绝 /a/b 误伤 /a/bc） */
const isUnderDir = (path: string, dir: string): boolean => {
  const norm = `${dir.replace(/[\\/]+$/, '')}/`;
  return path.startsWith(norm) || path === dir.replace(/[\\/]+$/, '');
};

export interface IScanMediaParams {
  /** 条目归属源（源 id / 空串表示不分源） */
  siteId: string;
  /** 扫描根目录 */
  dir: string;
  /** 强制重新刮削（忽略 .nfo 缓存） */
  force: boolean;
}

export interface IScanMediaResult {
  total: number;
  scraped: number;
  failed: number;
}

/** 扫描一个媒体目录并入库（两级聚合语义见文件头注释）；目录为空或不存在直接抛错。 */
export async function scanMediaDir({ siteId, dir, force }: IScanMediaParams): Promise<IScanMediaResult> {
  if (isStrEmpty(dir)) {
    throw new Error('dir is required');
  }

  // 限制扫描深度，避免递归过深
  const files = await readDirFaster(dir, 6, (path) => {
    const base = path.split(/[\\/]/).pop() || '';
    return base.startsWith('.') || /^node_modules$/.test(base);
  });

  const videoFiles = files.filter((path) => VIDEO_EXTENSIONS.includes(extname(path).toLowerCase()));

  let scraped = 0;
  let failed = 0;

  // ---- 两级聚合（Kodi 式）：同目录多个"集标记"文件 → 一部剧 tv + episode 集；其余单文件 = movie ----
  // 1) 按父目录分组
  const byDir = new Map<string, string[]>();
  for (const path of videoFiles) {
    const dirOf = path.replace(/[\\/]+[^\\/]+$/, '');
    const list = byDir.get(dirOf) ?? [];
    list.push(path);
    byDir.set(dirOf, list);
  }

  /** 保持磁盘上仍存在的文件路径集合（清理用） */
  const keptPaths = new Set<string>();
  /** 本轮聚合出的 tv id（清理用：目录不再是剧集时移除旧 tv） */
  const keptTvIds = new Set<string>();
  const now = Date.now();

  for (const [groupDir, paths] of byDir) {
    // 该目录下命中"集标记"的文件（可能同时混有预告片等非集文件）
    const epFiles = paths.filter(isEpisodeFile);
    // 兜底：文件名无标准集标记（如 "剧名 01.mkv"、"剧名 E01.mkv"）时，
    // 同目录 ≥2 个文件共享同一剧名主干 → 仍视为剧集目录
    const stemCount = new Map<string, number>();
    for (const p of paths) {
      const stem = episodeStemOf(p);
      stemCount.set(stem, (stemCount.get(stem) ?? 0) + 1);
    }
    const sharedStem = [...stemCount.entries()].filter(([, n]) => n >= 2).map(([s]) => s);
    const showCandidates =
      epFiles.length >= 2
        ? epFiles
        : sharedStem.length > 0
          ? paths.filter((p) => sharedStem.includes(episodeStemOf(p)))
          : [];
    const isShowDir = showCandidates.length >= 2;
    try {
      if (isShowDir) {
        // 2a) 剧集目录：一个 tv 节目 + 每个集文件 = episode
        const sorted = [...showCandidates].sort(naturalCompare);
        // 节目名：优先从第一个集文件刮削/解析出的剧名
        const parsed = parseFileName(sorted[0]);
        const showName = parsed.name || dirNameOf(groupDir);
        const existingShow = await dbService.media.getByField({ siteId, kind: 'tv', path: groupDir });
        const showDoc: IModels['media'] = {
          id: existingShow?.[0]?.id ?? randomUUID(),
          siteId,
          kind: 'tv',
          parentId: '',
          epIndex: 0,
          path: groupDir,
          name: showName,
          type: '电视剧',
          year: parsed.year ?? 0,
          poster: '',
          blurb: '',
          score: '',
          director: '',
          actor: '',
          content: '',
          isScraped: false,
          createdAt: existingShow?.[0]?.createdAt ?? now,
          updatedAt: now,
        };

        // 已入库剧集：非 force 且已刮削过 → 直接沿用元数据；force 或未刮削 → 用第一集刮削
        if (!force && existingShow?.[0]?.isScraped) {
          showDoc.name = existingShow[0].name || showDoc.name;
          showDoc.year = existingShow[0].year ?? showDoc.year;
          showDoc.poster = existingShow[0].poster || '';
          showDoc.blurb = existingShow[0].blurb || '';
          showDoc.score = existingShow[0].score || '';
          showDoc.director = existingShow[0].director || '';
          showDoc.actor = existingShow[0].actor || '';
          showDoc.content = existingShow[0].content || '';
          showDoc.isScraped = true;
        } else {
          const result = await scrapeMedia(sorted[0], force);
          showDoc.name = result.name || showDoc.name;
          showDoc.year = result.year ?? showDoc.year;
          showDoc.poster = result.poster ?? '';
          showDoc.blurb = result.blurb ?? '';
          showDoc.score = result.score ?? '';
          showDoc.director = result.director ?? '';
          showDoc.actor = result.actor ?? '';
          showDoc.content = result.content ?? '';
          showDoc.isScraped = result.isScraped;
          result.isScraped ? scraped++ : failed++;
        }

        if (existingShow?.[0]?.id) {
          await dbService.media.update([existingShow[0].id], showDoc);
        } else {
          await dbService.media.add(showDoc);
        }
        const showId = existingShow?.[0]?.id || showDoc.id;
        if (!showId) {
          throw new Error('Failed to persist tv show');
        }
        keptTvIds.add(showId);

        // 每个集文件 = episode（挂到 tv 下）
        for (const [index, epPath] of sorted.entries()) {
          keptPaths.add(epPath);
          try {
            const existingEp = await dbService.media.getByField({ siteId, path: epPath });
            // 集名保留文件名（含 S01E01 等标记）供选集显示；旧独立电影条目升级时保留其原名
            const epName =
              existingEp?.[0]?.kind === 'episode'
                ? existingEp[0].name
                : epPath
                    .split(/[\\/]/)
                    .pop()
                    ?.replace(/\.[^.]+$/, '') || dirNameOf(epPath);
            const epDoc: IModels['media'] = {
              id: existingEp?.[0]?.id ?? randomUUID(),
              siteId,
              kind: 'episode',
              parentId: showId,
              epIndex: index + 1,
              path: epPath,
              name: epName,
              type: '电视剧',
              year: existingEp?.[0]?.year ?? parseFileName(epPath).year ?? 0,
              poster: existingEp?.[0]?.poster ?? '',
              blurb: existingEp?.[0]?.blurb ?? '',
              score: existingEp?.[0]?.score ?? '',
              director: existingEp?.[0]?.director ?? '',
              actor: existingEp?.[0]?.actor ?? '',
              content: existingEp?.[0]?.content ?? '',
              isScraped: existingEp?.[0]?.isScraped ?? false,
              createdAt: existingEp?.[0]?.createdAt ?? now,
              updatedAt: now,
            };
            if (existingEp?.[0]?.id) {
              await dbService.media.update([existingEp[0].id], epDoc);
            } else {
              await dbService.media.add(epDoc);
            }
          } catch {
            failed++;
          }
        }

        // 目录内非集文件（预告/花絮等，不在 showCandidates 中）按独立电影处理
        const strayPaths = paths.filter((p) => !showCandidates.includes(p));
        for (const strayPath of strayPaths) {
          keptPaths.add(strayPath);
          try {
            const existing = await dbService.media.getByField({ siteId, path: strayPath });
            if (!force && existing?.[0]?.isScraped) continue;
            const result = await scrapeMedia(strayPath, force);
            const strayDoc: IModels['media'] = {
              id: existing?.[0]?.id ?? randomUUID(),
              siteId,
              kind: 'movie',
              parentId: '',
              epIndex: 0,
              path: strayPath,
              ...{ name: result.name, year: result.year ?? 0 },
              type: result.type ?? '',
              poster: result.poster ?? '',
              blurb: result.blurb ?? '',
              score: result.score ?? '',
              director: result.director ?? '',
              actor: result.actor ?? '',
              content: result.content ?? '',
              isScraped: result.isScraped,
              createdAt: existing?.[0]?.createdAt ?? now,
              updatedAt: now,
            };
            if (existing?.[0]?.id) {
              await dbService.media.update([existing[0].id], strayDoc);
            } else {
              await dbService.media.add(strayDoc);
            }
            result.isScraped ? scraped++ : failed++;
          } catch {
            failed++;
          }
        }
      } else {
        // 2b) 非剧集目录：每个视频文件 = 独立电影条目
        for (const path of paths) {
          keptPaths.add(path);
          try {
            const existing = await dbService.media.getByField({ siteId, path });
            // 已入库且已刮削成功：非 force 时跳过刮削（nfo 缓存已写入，无需重复请求豆瓣）
            if (!force && existing?.[0]?.isScraped) {
              continue;
            }

            const result = await scrapeMedia(path, force);

            const doc: IModels['media'] = {
              id: existing?.[0]?.id ?? randomUUID(),
              siteId,
              kind: 'movie',
              parentId: '',
              epIndex: 0,
              path,
              name: result.name,
              type: result.type ?? '',
              year: result.year ?? 0,
              poster: result.poster ?? '',
              blurb: result.blurb ?? '',
              score: result.score ?? '',
              director: result.director ?? '',
              actor: result.actor ?? '',
              content: result.content ?? '',
              isScraped: result.isScraped,
              createdAt: existing?.[0]?.createdAt ?? now,
              updatedAt: now,
            };

            if (existing?.[0]?.id) {
              await dbService.media.update([existing[0].id], doc);
            } else {
              await dbService.media.add(doc);
            }

            result.isScraped ? scraped++ : failed++;
          } catch {
            failed++;
          }
        }
      }
    } catch {
      failed += paths.length;
    }
  }

  // 3) 清理（范围限定在本次扫描的根目录下）：
  //    - movie/episode：磁盘文件已不存在 → 删除
  //    - tv：本轮目录不再是剧集目录（或已删除）→ 删除整部剧
  try {
    const stale = await dbService.media.getByField({ siteId });
    const removedIds: string[] = [];
    const staleShows: string[] = [];
    for (const doc of stale) {
      if (!isUnderDir(doc.path, dir)) continue;
      if (doc.kind === 'tv') {
        if (!keptTvIds.has(doc.id)) staleShows.push(doc.id);
      } else if (!keptPaths.has(doc.path)) {
        removedIds.push(doc.id);
      }
    }
    if (!isArrayEmpty(staleShows)) {
      // 删剧集节目时连同其全部集一起删
      const episodes = stale.filter((doc) => doc.kind === 'episode' && staleShows.includes(doc.parentId));
      removedIds.push(...staleShows, ...episodes.map((e) => e.id));
    }
    if (!isArrayEmpty(removedIds)) {
      await dbService.media.remove(removedIds);
    }
  } catch {
    // 清理失败不阻塞扫描
  }

  return { total: videoFiles.length, scraped, failed };
}
