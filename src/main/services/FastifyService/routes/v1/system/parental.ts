import { parentalService } from '@main/services/ParentalService';
import { Type } from '@sinclair/typebox';
import type { FastifyPluginAsync } from 'fastify';

const API_PREFIX = 'system/parental';

const PinBodySchema = Type.Object({ pin: Type.String({ pattern: '^\\d{4,8}$' }) });

/** 家长控制配置（pinHash/failCount/failUntil 不外泄） */
const ConfigResponseSchema = Type.Object({
  enabled: Type.Boolean(),
  hasPin: Type.Boolean(),
  dailyLimitMinutes: Type.Integer(),
  allowedSites: Type.Array(Type.String()),
});

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  // 配置查询（不含敏感字段）
  fastify.get(`/${API_PREFIX}/config`, async (_req, reply) => {
    try {
      const config = await parentalService.getConfig();
      return reply.code(200).send({
        code: 0,
        msg: 'ok',
        data: {
          enabled: config.enabled,
          hasPin: !!config.pinHash,
          dailyLimitMinutes: config.dailyLimitMinutes,
          allowedSites: config.allowedSites,
        },
      });
    } catch (error) {
      return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
    }
  });

  // 设置/修改 PIN（已设 PIN 时须先 verify 通过；此处仅首次/验证后调用）
  fastify.post<{ Body: { pin: string } }>(
    `/${API_PREFIX}/pin`,
    { schema: { body: PinBodySchema } },
    async (req, reply) => {
      try {
        const ok = await parentalService.setPin(req.body.pin);
        return reply.code(200).send({ code: ok ? 0 : -1, msg: ok ? 'ok' : 'invalid pin', data: { success: ok } });
      } catch (error) {
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // PIN 校验（退出儿童模式/修改设置前调用；连续失败 5 次锁定 5 分钟）
  fastify.post<{ Body: { pin: string } }>(
    `/${API_PREFIX}/verify`,
    { schema: { body: PinBodySchema } },
    async (req, reply) => {
      try {
        const ok = await parentalService.verifyPin(req.body.pin);
        return reply.code(200).send({ code: ok ? 0 : -1, msg: ok ? 'ok' : 'verify failed', data: { success: ok } });
      } catch (error) {
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // 删除 PIN（body 须带已验证说明：路由侧要求先调 verify 成功；同时关闭儿童模式）
  fastify.post<{ Body: { pin: string } }>(
    `/${API_PREFIX}/pin/clear`,
    { schema: { body: PinBodySchema } },
    async (req, reply) => {
      try {
        const ok = await parentalService.verifyPin(req.body.pin);
        if (!ok) {
          return reply.code(200).send({ code: -1, msg: 'verify failed', data: { success: false } });
        }
        await parentalService.clearPin();
        return reply.code(200).send({ code: 0, msg: 'ok', data: { success: true } });
      } catch (error) {
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // 总开关（启用需已设 PIN）
  fastify.post<{ Body: { enabled: boolean } }>(
    `/${API_PREFIX}/enabled`,
    { schema: { body: Type.Object({ enabled: Type.Boolean() }) } },
    async (req, reply) => {
      try {
        const ok = await parentalService.setEnabled(req.body.enabled);
        return reply.code(200).send({ code: ok ? 0 : -1, msg: ok ? 'ok' : 'pin not set', data: { success: ok } });
      } catch (error) {
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // 每日观看时长上限（分钟）与白名单站点
  fastify.post<{ Body: { dailyLimitMinutes?: number; allowedSites?: string[] } }>(
    `/${API_PREFIX}/rules`,
    {
      schema: {
        body: Type.Partial(
          Type.Object({
            dailyLimitMinutes: Type.Integer({ minimum: 0, maximum: 1440 }),
            allowedSites: Type.Array(Type.String()),
          }),
        ),
      },
    },
    async (req, reply) => {
      try {
        const { dailyLimitMinutes, allowedSites } = req.body;
        if (typeof dailyLimitMinutes === 'number') await parentalService.setDailyLimit(dailyLimitMinutes);
        if (Array.isArray(allowedSites)) await parentalService.setAllowedSites(allowedSites);
        return reply.code(200).send({ code: 0, msg: 'ok', data: null });
      } catch (error) {
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // 状态查询：儿童模式是否生效 + 今日已看/上限（TV 端锁屏与剩余时长展示）
  fastify.get(`/${API_PREFIX}/status`, async (_req, reply) => {
    try {
      const config = await parentalService.getConfig();
      const watched = config.enabled ? await parentalService.todayWatchedMinutes() : 0;
      return reply.code(200).send({
        code: 0,
        msg: 'ok',
        data: {
          enabled: config.enabled,
          watchedMinutes: watched,
          dailyLimitMinutes: config.dailyLimitMinutes,
          remainingMinutes:
            config.enabled && config.dailyLimitMinutes > 0 ? Math.max(0, config.dailyLimitMinutes - watched) : -1,
          allowedSites: config.allowedSites,
        },
      });
    } catch (error) {
      return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
    }
  });

  // ConfigResponseSchema 保留引用（响应校验后续接入时使用）
  void ConfigResponseSchema;
};

export default api;
