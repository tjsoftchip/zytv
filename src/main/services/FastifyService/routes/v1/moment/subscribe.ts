import { dbService } from '@main/services/DbService';
import type {
  AddSubscribeBody,
  DeleteSubscribeBody,
  FindSubscribeDetailQuery,
  GetSubscribePageQuery,
  PutSubscribeBody,
} from '@server/schemas/v1/moment/subscribe';
import {
  addSchema,
  deleteSchema,
  findDetailSchema,
  getDetailSchema,
  pageSchema,
  putSchema,
  updatesCountSchema,
} from '@server/schemas/v1/moment/subscribe';
import type { FastifyPluginAsync } from 'fastify';

const API_PREFIX = 'moment/subscribe';

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  // 订阅（幂等：siteSource+videoId 唯一索引兜底，重复订阅返回原记录）
  fastify.post<{ Body: AddSubscribeBody }>(
    `/${API_PREFIX}`,
    {
      schema: addSchema,
    },
    async (req, reply) => {
      try {
        const dbRes = await dbService.subscribe.addUnique({
          videoId: req.body.videoId,
          siteSource: req.body.siteSource,
          videoName: req.body.videoName ?? null,
          videoImage: req.body.videoImage ?? null,
          lastIndex: req.body.lastIndex ?? 0,
          totalIndex: req.body.totalIndex ?? 0,
          lastCheckAt: 0,
          notifyEnabled: true,
        });
        return reply.code(200).send({ code: 0, msg: 'ok', data: dbRes });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // 取消订阅：id 数组或 siteSource+videoId 联合定位
  fastify.delete<{ Body: DeleteSubscribeBody }>(
    `/${API_PREFIX}`,
    {
      schema: deleteSchema,
    },
    async (req, reply) => {
      try {
        const { id = [], siteSource, videoId } = req.body || {};
        if (id.length !== 0) {
          await dbService.subscribe.remove(id);
        } else if (siteSource && videoId) {
          await dbService.subscribe.removeByVideo(siteSource, videoId);
        } else {
          await dbService.subscribe.clear();
        }
        return reply.code(200).send({ code: 0, msg: 'ok', data: null });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // 更新订阅：已看集数 / 通知开关 / 总集数
  fastify.put<{ Body: PutSubscribeBody }>(
    `/${API_PREFIX}`,
    {
      schema: putSchema,
    },
    async (req, reply) => {
      try {
        const { id, doc } = req.body;
        const dbRes = await dbService.subscribe.update(id, doc);
        return reply.code(200).send({ code: 0, msg: 'ok', data: dbRes });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // 订阅列表（分页 + 关键词）
  fastify.get<{ Querystring: GetSubscribePageQuery }>(
    `/${API_PREFIX}/page`,
    {
      schema: pageSchema,
    },
    async (req, reply) => {
      try {
        const { pageNum = 1, pageSize = 20, kw } = req.query;
        const dbResPage = await dbService.subscribe.page(pageNum, pageSize, kw);
        return reply.code(200).send({ code: 0, msg: 'ok', data: dbResPage });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // 是否已订阅（详情页追剧按钮态）
  fastify.get<{ Querystring: FindSubscribeDetailQuery }>(
    `/${API_PREFIX}/find`,
    {
      schema: findDetailSchema,
    },
    async (req, reply) => {
      try {
        const { siteSource, videoId } = req.query;
        const dbRes = await dbService.subscribe.getByField({ siteSource, videoId });
        return reply.code(200).send({ code: 0, msg: 'ok', data: dbRes?.[0] ?? {} });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // 有更新的订阅数（TV 首页横幅：totalIndex > lastIndex 的订阅条数）
  fastify.get(
    `/${API_PREFIX}/updates/count`,
    {
      schema: updatesCountSchema,
    },
    async (_req, reply) => {
      try {
        const rows = await dbService.subscribe.all();
        const count = rows.filter((r) => r.totalIndex > r.lastIndex).length;
        return reply.code(200).send({ code: 0, msg: 'ok', data: { count } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // 订阅详情（by id）
  fastify.get<{ Params: { id: string } }>(
    `/${API_PREFIX}/:id`,
    {
      schema: getDetailSchema,
    },
    async (req, reply) => {
      try {
        const { id } = req.params;
        const dbRes = await dbService.subscribe.get(id);
        return reply.code(200).send({ code: 0, msg: 'ok', data: dbRes ?? {} });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
