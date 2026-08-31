import { Buffer } from 'node:buffer';
import type { IncomingMessage } from 'node:http';
import http from 'node:http';
import https from 'node:https';

import { loggerService } from '@logger';
import type { StreamQuery } from '@server/schemas/v0/dlna';
import { StreamQuerySchema } from '@server/schemas/v0/dlna';
import { LOG_MODULE } from '@shared/config/logger';
import { USER_AGENT } from '@shared/config/userAgent';
import { isObjectEmpty, isString } from '@shared/modules/validate';
import type { FastifyPluginAsync } from 'fastify';

const API_PREFIX = 'dlna/stream';
const logger = loggerService.withContext(LOG_MODULE.DLNA);

/** 转发给上游的响应头（跳过逐跳头与跨域头，由本服务自行决定） */
const PASS_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'last-modified',
  'etag',
];

/** 原生 http(s) GET，返回可管道的 IncomingMessage */
const upstreamGet = (target: URL, headers: Record<string, string>): Promise<IncomingMessage> => {
  return new Promise((resolve, reject) => {
    const mod = target.protocol === 'https:' ? https : http;
    const req = mod.request(target, { method: 'GET', headers }, (res) => resolve(res));
    req.setTimeout(15000, () => req.destroy(new Error('upstream timeout')));
    req.on('error', reject);
    req.end();
  });
};

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  /**
   * DLNA 流代理：把带 Referer/UA 等要求的上游媒体地址转成局域网裸直链，
   * 供电视端 DLNA 渲染器拉流。Range 断点续传原样透传。
   * Query: u = 目标地址 base64url；h = 上游 headers JSON base64url（可选）。
   */
  fastify.get<{ Querystring: StreamQuery }>(
    `/${API_PREFIX}`,
    {
      schema: { querystring: StreamQuerySchema },
    },
    async (req, reply) => {
      let target: URL;
      let upstreamHeaders: Record<string, string> = {};
      try {
        const url = Buffer.from(req.query.u, 'base64url').toString('utf8');
        target = new URL(url);
        if (!['http:', 'https:'].includes(target.protocol)) throw new Error('bad protocol');
        if (req.query.h) {
          const parsed = JSON.parse(Buffer.from(req.query.h, 'base64url').toString('utf8'));
          if (parsed && typeof parsed === 'object' && !isObjectEmpty(parsed)) {
            upstreamHeaders = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k.toLowerCase(), String(v)]));
          }
        }
      } catch (error) {
        logger.warn(`DLNA stream invalid query: ${(error as Error).message}`);
        return reply.code(400).send({ code: -1, msg: 'Invalid query', data: null });
      }

      try {
        const headers: Record<string, string> = {
          'User-Agent': USER_AGENT.PC_DARWIN_CHROME,
          ...upstreamHeaders,
        };
        // Range 必须透传，否则电视端拖动进度条会失效
        const range = req.headers.range;
        if (isString(range)) headers.Range = range;

        const upstream = await upstreamGet(target, headers);

        const replyHeaders: Record<string, string | number> = {};
        for (const key of PASS_RESPONSE_HEADERS) {
          const value = upstream.headers[key];
          if (value !== undefined) replyHeaders[key] = value as string | number;
        }

        logger.debug(`DLNA stream ${upstream.statusCode} ${target.host}${target.pathname}`);

        return reply
          .code(upstream.statusCode ?? 502)
          .headers(replyHeaders)
          .send(upstream);
      } catch (error) {
        fastify.log.error(error);
        return reply.code(502).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
