import { request } from '@main/utils/request';
import type { ImageQuery } from '@server/schemas/v1/file/image';
import { imageSchema } from '@server/schemas/v1/file/image';
import { isHttp } from '@shared/modules/validate';
import type { FastifyPluginAsync } from 'fastify';

const API_PREFIX = 'file/image';

/**
 * 远程图片代理：豆瓣等图床带 Referer 反盗链，直连 <img> 会被 418 拒绝。
 * 经此路由转发并携带 Referer 头，媒体库海报即可正常显示。
 */
const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.get<{ Querystring: ImageQuery }>(
    `/${API_PREFIX}`,
    {
      schema: imageSchema,
      exposeHeadRoute: false,
    },
    async (req, reply) => {
      try {
        const { url } = req.query;

        if (!isHttp(url)) {
          return reply.code(400).send({ code: -1, msg: 'invalid url', data: null });
        }

        const headers: Record<string, string> = {
          // 豆瓣图床校验 Referer 来源
          Referer: 'https://movie.douban.com',
        };
        const rangeHeader = req.headers.range;
        if (rangeHeader) headers.Range = rangeHeader;

        const {
          data: stream,
          status,
          headers: respHeaders,
        } = await request.request({
          url,
          method: 'GET',
          responseType: 'stream',
          headers,
        });

        if (respHeaders?.['content-type']) reply.header('Content-Type', respHeaders['content-type']);
        if (respHeaders?.['content-length']) reply.header('Content-Length', respHeaders['content-length']);
        if (respHeaders?.['content-range']) reply.header('Content-Range', respHeaders['content-range']);
        if (respHeaders?.['accept-ranges']) reply.header('Accept-Ranges', respHeaders['accept-ranges']);
        if (respHeaders?.['cache-control']) reply.header('Cache-Control', respHeaders['cache-control']);

        return reply.code(status ?? 200).send(stream);
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
