import { extname } from 'node:path';

import { dbService } from '@main/services/DbService';
import { readDirFaster } from '@main/utils/file';
import type {
  DeleteMediaBody,
  GetMediaDetailParams,
  GetMediaPageQuery,
  ScanMediaBody,
  ScrapeMediaBody,
} from '@server/schemas/v1/flim/media';
import { deleteSchema, getDetailSchema, pageSchema, scanSchema, scrapeSchema } from '@server/schemas/v1/flim/media';
import { isArrayEmpty, isNil, isPositiveFiniteNumber, isStrEmpty } from '@shared/modules/validate';
import type { IModels } from '@shared/types/db';
import { randomUUID } from '@zy/crypto';
import type { FastifyPluginAsync } from 'fastify';

import { parseFileName, scrapeMedia } from './utils/scrape';

const API_PREFIX = 'film/media';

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

/**
 * 剧集标记：文件名含 SxxExx / 第x集 / EPx 等才视为"剧的一集"，
 * 参与目录聚合为 tv 节目；否则按独立电影条目处理。
 * （裸 E01 / 纯数字序号靠 episodeStemOf 的尾部集号剥离兜底识别）
 */
const EPISODE_PATTERN = /S\d{1,2}E\d{1,3}|第\s*\d{1,4}\s*[集话話]|EP\s*[-_.]?\d{1,4}/i;

const isEpisodeFile = (filePath: string): boolean => {
  const base = filePath.split(/[\\/]/).pop() || '';
  return EPISODE_PATTERN.test(base);
};

/** 剥离文件名尾部的集号（E01 / 第3集 / EP02 / 纯数字 01 等），供聚合判断 */
const stripTrailingEpisodeNo = (name: string): string => {
  const noChineseEp = name.replace(/\s*第\s*\d{1,4}\s*[集话話]\s*$/, ' ');
  // 先剥离尾部纯数字（含空格前缀），再剥离可能的 "e"（如 "Show E01" → "Show"）
  const noDigits = noChineseEp.replace(/\s*\d{1,4}\s*$/, ' ').trim();
  return noDigits.replace(/e\s*$/i, ' ').trim();
};

/**
 * 提取剧名主干：去掉集标记/年份/质量后缀与尾部集号。
 * 同目录 ≥2 个文件共享同一主干 → 视为同一部剧的集。
 */
const episodeStemOf = (filePath: string): string => {
  const { name } = parseFileName(filePath);
  return stripTrailingEpisodeNo(name.replace(EPISODE_PATTERN, ' '))
    .replace(/\b(?:19\d{2}|20\d{2})\b/g, ' ')
    .replace(/[\s._-]+/g, ' ')
    .trim()
    .toLowerCase();
};

/** 自然排序（S01E02 < S01E10），供剧集内排序 */
const naturalCompare = (a: string, b: string): number => {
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
const dirNameOf = (dir: string): string => {
  const seg = dir.replace(/[\\/]+$/, '').split(/[\\/]/);
  return seg.pop() || dir;
};

/** 判断两个目录字符串是否同前缀归属（清理用，杜绝 /a/b 误伤 /a/bc） */
const isUnderDir = (path: string, dir: string): boolean => {
  const norm = `${dir.replace(/[\\/]+$/, '')}/`;
  return path.startsWith(norm) || path === dir.replace(/[\\/]+$/, '');
};

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.post<{ Body: ScanMediaBody }>(
    `/${API_PREFIX}/scan`,
    {
      schema: scanSchema,
    },
    async (req, reply) => {
      try {
        const { siteId = '', dir, force = false } = req.body;

        if (isStrEmpty(dir)) {
          return reply.code(400).send({ code: -1, msg: 'dir is required', data: null });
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

        return reply.code(200).send({
          code: 0,
          msg: 'ok',
          data: { total: videoFiles.length, scraped, failed },
        });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  fastify.get<{ Querystring: GetMediaPageQuery }>(
    `/${API_PREFIX}/page`,
    {
      schema: pageSchema,
    },
    async (req, reply) => {
      try {
        const { pageNum = 1, pageSize = 20, kw, kind } = req.query;

        const page = isPositiveFiniteNumber(pageNum) ? pageNum : 1;
        const size = isPositiveFiniteNumber(pageSize) ? pageSize : 20;

        const res = await dbService.media.page(page, size, kw, kind);
        return reply.code(200).send({ code: 0, msg: 'ok', data: res });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  fastify.get<{ Params: GetMediaDetailParams }>(
    `/${API_PREFIX}/:id`,
    {
      schema: getDetailSchema,
    },
    async (req, reply) => {
      try {
        const { id } = req.params;
        const doc = await dbService.media.get(id);
        if (isNil(doc)) {
          return reply.code(200).send({ code: 0, msg: 'ok', data: {} });
        }
        // tv 节目附带集列表（episode 行按 epIndex 升序），供详情选集
        if (doc.kind === 'tv') {
          const episodes = await dbService.media.episodesOf(id);
          return reply.code(200).send({ code: 0, msg: 'ok', data: { ...doc, episodes } });
        }
        return reply.code(200).send({ code: 0, msg: 'ok', data: doc });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  fastify.post<{ Body: ScrapeMediaBody }>(
    `/${API_PREFIX}/scrape`,
    {
      schema: scrapeSchema,
    },
    async (req, reply) => {
      try {
        const { id } = req.body;
        if (isArrayEmpty(id)) {
          return reply.code(400).send({ code: -1, msg: 'id is required', data: null });
        }

        let scraped = 0;
        let failed = 0;

        for (const mediaId of id) {
          try {
            const doc = await dbService.media.get(mediaId);
            if (isNil(doc) || isStrEmpty(doc.path)) {
              failed++;
              continue;
            }

            // force=true：删除旧 nfo 后重新豆瓣刮削
            const result = await scrapeMedia(doc.path, true);
            await dbService.media.update([mediaId], {
              ...doc,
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
              updatedAt: Date.now(),
            });

            result.isScraped ? scraped++ : failed++;
          } catch {
            failed++;
          }
        }

        return reply.code(200).send({ code: 0, msg: 'ok', data: { scraped, failed } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  fastify.delete<{ Body: DeleteMediaBody }>(
    `/${API_PREFIX}`,
    {
      schema: deleteSchema,
    },
    async (req, reply) => {
      try {
        const { id } = req.body || {};
        if (id && id.length !== 0) {
          // tv 节目删除时联动删除其集（episode 行挂 parentId）
          const removeIds = [...id];
          const topLevel = await dbService.media.getTopLevelByIds(id);
          for (const row of topLevel) {
            if (row.kind === 'tv') {
              const eps = await dbService.media.episodesOf(row.id);
              removeIds.push(...eps.map((e) => e.id));
            }
          }
          await dbService.media.remove(removeIds);
        } else {
          await dbService.media.clear();
        }
        return reply.code(200).send({ code: 0, msg: 'ok', data: null });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
