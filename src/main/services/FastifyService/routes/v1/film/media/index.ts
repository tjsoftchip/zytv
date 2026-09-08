import { dbService } from '@main/services/DbService';
import type {
  DeleteMediaBody,
  GetMediaDetailParams,
  GetMediaPageQuery,
  ScanMediaBody,
  ScrapeMediaBody,
} from '@server/schemas/v1/flim/media';
import { deleteSchema, getDetailSchema, pageSchema, scanSchema, scrapeSchema } from '@server/schemas/v1/flim/media';
import { isArrayEmpty, isNil, isPositiveFiniteNumber, isStrEmpty } from '@shared/modules/validate';
import type { FastifyPluginAsync } from 'fastify';

import { scanMediaDir } from './utils/mediaScan';
import { scrapeMedia } from './utils/scrape';

const API_PREFIX = 'film/media';

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  // POST /api/v1/film/media/scan —— 扫描媒体目录入库（两级聚合实现见 utils/mediaScan.ts，
  // film 侧保持原契约；本地影视库"媒体源"入口见 /api/v1/library/scan）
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

        const data = await scanMediaDir({ siteId, dir, force });
        return reply.code(200).send({ code: 0, msg: 'ok', data });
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
