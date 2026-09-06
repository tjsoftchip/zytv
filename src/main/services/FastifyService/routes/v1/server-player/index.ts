import { serverPlayerService } from '@main/services/ServerPlayerService';
import type { ServerPlayerPlayBody } from '@server/schemas/v1/serverPlayer';
import {
  serverPlayerNextSchema,
  serverPlayerPlaySchema,
  serverPlayerStatusSchema,
  serverPlayerStopSchema,
  serverPlayerToggleSchema,
} from '@server/schemas/v1/serverPlayer';
import type { FastifyPluginAsync } from 'fastify';

const API_PREFIX = 'server-player';

/**
 * /api/v1/server-player/* —— 服务器端播放器（远程点播机场景）
 * 把音乐播放到服务器声卡；前端音乐播放器切到"服务器"模式后通过此组端点控制。
 */
const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  // POST /api/v1/server-player/play —— 播放一首（替换当前）
  fastify.post<{ Body: ServerPlayerPlayBody }>(
    `/${API_PREFIX}/play`,
    { schema: serverPlayerPlaySchema },
    async (req, reply) => {
      try {
        const { source, id, name, singer, quality, path } = req.body;
        await serverPlayerService.play({ source, id, name, singer, path }, quality ?? '320k');
        return reply.code(200).send({ code: 0, msg: 'ok', data: null });
      } catch (error) {
        fastify.log.warn(`[server-player] play 失败: ${(error as Error)?.message ?? String(error)}`);
        return reply.code(200).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // POST /api/v1/server-player/toggle —— 暂停/恢复
  fastify.post(`/${API_PREFIX}/toggle`, { schema: serverPlayerToggleSchema }, async (_req, reply) => {
    try {
      const paused = serverPlayerService.togglePause();
      return reply.code(200).send({ code: 0, msg: 'ok', data: { paused } });
    } catch (error) {
      return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
    }
  });

  // POST /api/v1/server-player/next —— 播放下一条队列
  fastify.post(`/${API_PREFIX}/next`, { schema: serverPlayerNextSchema }, async (_req, reply) => {
    try {
      const hasNext = await serverPlayerService.next();
      return reply.code(200).send({ code: 0, msg: 'ok', data: { hasNext } });
    } catch (error) {
      return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
    }
  });

  // POST /api/v1/server-player/stop —— 停止
  fastify.post(`/${API_PREFIX}/stop`, { schema: serverPlayerStopSchema }, async (_req, reply) => {
    try {
      serverPlayerService.stop();
      return reply.code(200).send({ code: 0, msg: 'ok', data: null });
    } catch (error) {
      return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
    }
  });

  // GET /api/v1/server-player/status —— 状态（前端轮询）
  fastify.get(`/${API_PREFIX}/status`, { schema: serverPlayerStatusSchema }, async (_req, reply) => {
    return reply.code(200).send({ code: 0, msg: 'ok', data: serverPlayerService.getStatus() });
  });
};

export default api;
