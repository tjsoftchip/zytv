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
import type { FastifyPluginAsync } from 'fastify';

import { scrapeMedia } from './utils/scrape';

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

        // 清理：该目录（前缀匹配）下磁盘已消失的库记录
        if (!isArrayEmpty(videoFiles)) {
          try {
            const stale = await dbService.media.getByField({ siteId });
            const removed = stale
              .filter((doc) => (doc.path || '').startsWith(dir) && !videoFiles.includes(doc.path))
              .map((doc) => doc.id);
            if (!isArrayEmpty(removed)) {
              await dbService.media.remove(removed);
            }
          } catch {
            // 清理失败不阻塞扫描
          }
        }

        for (const path of videoFiles) {
          try {
            const existing = await dbService.media.getByField({ siteId, path });
            // 已入库且已刮削成功：非 force 时跳过刮削（nfo 缓存已写入，无需重复请求豆瓣）
            if (!force && existing?.[0]?.isScraped) {
              continue;
            }

            const result = await scrapeMedia(path, force);

            const doc: IModels['media'] = {
              id: existing?.[0]?.id ?? '',
              siteId,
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
              createdAt: existing?.[0]?.createdAt ?? Date.now(),
              updatedAt: Date.now(),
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
        const { pageNum = 1, pageSize = 20, kw } = req.query;

        const page = isPositiveFiniteNumber(pageNum) ? pageNum : 1;
        const size = isPositiveFiniteNumber(pageSize) ? pageSize : 20;

        const res = await dbService.media.page(page, size, kw);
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
        const res = await dbService.media.get(id);
        return reply.code(200).send({ code: 0, msg: 'ok', data: res ?? {} });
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
          await dbService.media.remove(id);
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
