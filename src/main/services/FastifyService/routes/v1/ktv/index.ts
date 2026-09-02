import { dbService } from '@main/services/DbService';
import { analysisQueue } from '@main/services/KtvService/AnalysisQueue';
import { scanDirectory } from '@main/services/KtvService/SongScanner';
import type { AnalyzeKtvBody, CancelKtvBody, GetKtvPageQuery, ScanKtvBody } from '@server/schemas/v1/ktv';
import { analyzeSchema, cancelSchema, pageSchema, scanSchema, statusSchema } from '@server/schemas/v1/ktv';
import { isArrayEmpty, isStrEmpty } from '@shared/modules/validate';
import type { FastifyPluginAsync } from 'fastify';

const API_PREFIX = 'ktv';

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  // POST /api/v1/ktv/scan —— 扫描目录入库
  fastify.post<{ Body: ScanKtvBody }>(
    `/${API_PREFIX}/scan`,
    {
      schema: scanSchema,
    },
    async (req, reply) => {
      try {
        const { dir, force = false } = req.body;

        if (isStrEmpty(dir)) {
          return reply.code(400).send({ code: -1, msg: 'dir is required', data: null });
        }

        const result = await scanDirectory(dir, { force });
        let added = 0;

        for (const song of result.songs) {
          try {
            const existing = await dbService.ktv.getByPath(song.path);
            // 已分析过的记录保持分析状态；仅更新元数据
            await dbService.ktv.upsertByPath({
              ...song,
              ...(existing
                ? {
                    isAnalyzed: existing.isAnalyzed,
                    language: existing.language,
                    transcriptSource: existing.transcriptSource,
                    key: existing.key,
                    overrideKey: existing.overrideKey,
                    tempo: existing.tempo,
                    keyOffset: existing.keyOffset,
                    noStems: existing.noStems,
                    error: existing.error,
                  }
                : {
                    isAnalyzed: false,
                    language: null,
                    transcriptSource: null,
                    key: null,
                    overrideKey: null,
                    tempo: 1,
                    keyOffset: 0,
                    noStems: false,
                    error: null,
                  }),
            });
            added += 1;
          } catch (error) {
            result.errors.push(`${song.path}: ${(error as Error).message}`);
          }
        }

        return reply.code(200).send({
          code: 0,
          msg: 'ok',
          data: { total: result.total, added, errors: result.errors },
        });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/ktv/songs —— 分页列表
  fastify.get<{ Querystring: GetKtvPageQuery }>(
    `/${API_PREFIX}/songs`,
    {
      schema: pageSchema,
    },
    async (req, reply) => {
      try {
        const { pageNum = 1, pageSize = 20, kw, analyzed } = req.query;
        const resp = await dbService.ktv.page(pageNum, pageSize, kw, analyzed);
        return reply.code(200).send({ code: 0, msg: 'ok', data: resp });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/analyze —— 入队分析
  fastify.post<{ Body: AnalyzeKtvBody }>(
    `/${API_PREFIX}/analyze`,
    {
      schema: analyzeSchema,
    },
    async (req, reply) => {
      try {
        const { hashes, all } = req.body;

        if (all) {
          const pending = await dbService.ktv.page(1, 10_000, undefined, false);
          const enqueued = analysisQueue.enqueue(pending.list.map((song) => song.id));
          return reply.code(200).send({ code: 0, msg: 'ok', data: { enqueued } });
        }

        if (isArrayEmpty(hashes)) {
          return reply.code(400).send({ code: -1, msg: 'hashes or all is required', data: null });
        }

        const enqueued = analysisQueue.enqueue(hashes!);
        return reply.code(200).send({ code: 0, msg: 'ok', data: { enqueued } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/analysis/cancel —— 取消分析
  fastify.post<{ Body: CancelKtvBody }>(
    `/${API_PREFIX}/analysis/cancel`,
    {
      schema: cancelSchema,
    },
    async (req, reply) => {
      try {
        const { hashes, all } = req.body;
        const cancelled = all ? await analysisQueue.cancelAll() : await analysisQueue.cancel(hashes ?? []);
        return reply.code(200).send({ code: 0, msg: 'ok', data: { cancelled } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/ktv/analysis —— 队列状态
  fastify.get(
    `/${API_PREFIX}/analysis`,
    {
      schema: statusSchema,
    },
    async (_req, reply) => {
      try {
        const status = analysisQueue.status();
        return reply.code(200).send({ code: 0, msg: 'ok', data: status });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
