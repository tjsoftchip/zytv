/**
 * /api/v1/library/* —— 本地影视库（M1）：
 * - 媒体源配置 CRUD（tbl_setting KV mediaSources，见 ./store.ts）
 * - scan：按"源"或目录触发扫描（两级聚合/刮削算法复用 film/media/utils/mediaScan.ts）
 * - page / detail：读取 tbl_media（与 /film/media 同一张表、同一两级模型）
 *
 * 注册：routes/index.ts 自动收集 v1 下各分区目录的 index.ts 并挂载 api/v1 前缀（本文件即一例）。
 */
import { dbService } from '@main/services/DbService';
import type {
  LibraryDetailParams,
  LibraryPageQuery,
  LibraryRescrapeBody,
  LibraryScanBody,
  LibrarySourceAddBody,
  LibrarySourceDeleteBody,
  LibrarySourcePutBody,
  LibrarySourcePutParams,
} from '@server/schemas/v1/library';
import {
  libraryDetailSchema,
  libraryPageSchema,
  libraryRescrapeSchema,
  libraryScanSchema,
  librarySourceAddSchema,
  librarySourceDeleteSchema,
  librarySourceListSchema,
  librarySourcePutSchema,
} from '@server/schemas/v1/library';
import { isNil, isPositiveFiniteNumber, isStrEmpty } from '@shared/modules/validate';
import type { FastifyPluginAsync } from 'fastify';

import { scanMediaDir } from '../film/media/utils/mediaScan';
import { scrapeMedia } from '../film/media/utils/scrape';
import {
  addMediaSource,
  listMediaSources,
  markMediaSourceScanned,
  removeMediaSources,
  updateMediaSource,
} from './store';

const API_PREFIX = 'library';

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  // GET /api/v1/library/source —— 媒体源列表
  fastify.get(`/${API_PREFIX}/source`, { schema: librarySourceListSchema }, async (_req, reply) => {
    try {
      const data = await listMediaSources();
      return reply.code(200).send({ code: 0, msg: 'ok', data });
    } catch (error) {
      fastify.log.error(error);
      return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
    }
  });

  // POST /api/v1/library/source —— 新增媒体源
  fastify.post<{ Body: LibrarySourceAddBody }>(
    `/${API_PREFIX}/source`,
    { schema: librarySourceAddSchema },
    async (req, reply) => {
      try {
        const { name, type, path, isActive } = req.body;
        if (isStrEmpty(name) || isStrEmpty(path)) {
          return reply.code(400).send({ code: -1, msg: 'name/path is required', data: null });
        }
        const doc = await addMediaSource({ name: name.trim(), type, path: path.trim(), isActive });
        return reply.code(200).send({ code: 0, msg: 'ok', data: doc });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // PUT /api/v1/library/source/:id —— 更新媒体源
  fastify.put<{ Params: LibrarySourcePutParams; Body: LibrarySourcePutBody }>(
    `/${API_PREFIX}/source/:id`,
    { schema: librarySourcePutSchema },
    async (req, reply) => {
      try {
        const { id } = req.params;
        const doc = await updateMediaSource(id, req.body ?? {});
        if (!doc) {
          return reply.code(200).send({ code: -1, msg: `媒体源 ${id} 不存在`, data: null });
        }
        return reply.code(200).send({ code: 0, msg: 'ok', data: doc });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // DELETE /api/v1/library/source —— 删除媒体源（body.id 缺省清空全部）
  fastify.delete<{ Body: LibrarySourceDeleteBody }>(
    `/${API_PREFIX}/source`,
    { schema: librarySourceDeleteSchema },
    async (req, reply) => {
      try {
        const { id } = req.body ?? {};
        const removed = await removeMediaSources(id ?? []);
        return reply.code(200).send({ code: 0, msg: 'ok', data: removed });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/library/scan —— 按源或目录扫描入库（sourceId 与 dir 二选一，sourceId 优先）
  fastify.post<{ Body: LibraryScanBody }>(`/${API_PREFIX}/scan`, { schema: libraryScanSchema }, async (req, reply) => {
    try {
      const { sourceId, dir, force = false } = req.body ?? {};

      let scanDir = '';
      let siteId = '';
      if (sourceId) {
        const sources = await listMediaSources();
        const source = sources.find((s) => s.id === sourceId);
        if (!source) {
          return reply.code(200).send({ code: -1, msg: `媒体源 ${sourceId} 不存在`, data: null });
        }
        if (!source.isActive) {
          return reply.code(200).send({ code: -1, msg: `媒体源 ${source.name} 未启用`, data: null });
        }
        scanDir = source.path;
        siteId = source.id;
      } else if (dir) {
        scanDir = dir;
      }
      if (isStrEmpty(scanDir)) {
        return reply.code(400).send({ code: -1, msg: 'sourceId 与 dir 至少提供一个', data: null });
      }

      const data = await scanMediaDir({ siteId, dir: scanDir, force });
      // 源路径扫描成功后回写 lastScannedAt（供增量扫描/UI 展示；失败仅记日志）
      if (sourceId) {
        await markMediaSourceScanned(sourceId).catch((error) =>
          fastify.log.warn(`[library] mark source scanned failed: ${(error as Error).message}`),
        );
      }
      return reply.code(200).send({ code: 0, msg: 'ok', data });
    } catch (error) {
      fastify.log.error(error);
      return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
    }
  });

  // GET /api/v1/library/page —— 分页列表（顶层 movie/tv，tv 带 episodeCount）
  fastify.get<{ Querystring: LibraryPageQuery }>(
    `/${API_PREFIX}/page`,
    { schema: libraryPageSchema },
    async (req, reply) => {
      try {
        const { pageNum = 1, pageSize = 20, kw, kind, siteId } = req.query;
        const page = isPositiveFiniteNumber(pageNum) ? pageNum : 1;
        const size = isPositiveFiniteNumber(pageSize) ? pageSize : 20;
        const res = await dbService.media.page(page, size, kw, kind, siteId);
        return reply.code(200).send({ code: 0, msg: 'ok', data: res });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/library/:id —— 详情（tv 附带 episodes 集列表）
  fastify.get<{ Params: LibraryDetailParams }>(
    `/${API_PREFIX}/:id`,
    { schema: libraryDetailSchema },
    async (req, reply) => {
      try {
        const { id } = req.params;
        const doc = await dbService.media.get(id);
        if (isNil(doc)) {
          return reply.code(200).send({ code: 0, msg: 'ok', data: {} });
        }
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

  // POST /api/v1/library/rescrape —— 单条手动纠错：改名重刮
  // movie 用自身文件路径；tv 节目行 path 是目录，刮削目标用第一集文件（与 mediaScan 口径一致）
  fastify.post<{ Body: LibraryRescrapeBody }>(
    `/${API_PREFIX}/rescrape`,
    { schema: libraryRescrapeSchema },
    async (req, reply) => {
      try {
        const { id, name } = req.body;
        const doc = await dbService.media.get(id);
        if (isNil(doc)) {
          return reply.code(404).send({ code: -1, msg: 'media not found', data: null });
        }
        const filePath = doc.kind === 'tv' ? ((await dbService.media.episodesOf(id))[0]?.path ?? '') : doc.path;
        if (isStrEmpty(filePath)) {
          return reply.code(400).send({ code: -1, msg: 'no scrapable file for this item', data: null });
        }
        const result = await scrapeMedia(filePath, true, name?.trim() || undefined);
        if (result.isScraped) {
          await dbService.media.update([id], {
            ...doc,
            name: result.name || doc.name,
            year: result.year ?? doc.year ?? 0,
            type: result.type ?? doc.type,
            poster: result.poster ?? '',
            blurb: result.blurb ?? '',
            score: result.score ?? '',
            director: result.director ?? '',
            actor: result.actor ?? '',
            content: result.content ?? '',
            isScraped: true,
            updatedAt: Date.now(),
          });
        }
        return reply.code(200).send({
          code: 0,
          msg: 'ok',
          data: { isScraped: result.isScraped, name: result.name || doc.name, year: result.year },
        });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
