import { Buffer } from 'node:buffer';
import { createReadStream, statSync } from 'node:fs';
import { extname, isAbsolute } from 'node:path';

import { request } from '@main/utils/request';
import type { StreamQuery } from '@server/schemas/v1/file/stream';
import { streamSchema } from '@server/schemas/v1/file/stream';
import { isHttp, isStrEmpty } from '@shared/modules/validate';
import type { FastifyPluginAsync } from 'fastify';
import mime from 'mime-types';

const API_PREFIX = 'file/stream';

const parseRange = (range: string, size: number): { start: number; end: number } | null => {
  const match = range.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  const start = rawStart ? Number.parseInt(rawStart, 10) : NaN;
  const end = rawEnd ? Number.parseInt(rawEnd, 10) : NaN;

  if (Number.isNaN(start) && Number.isNaN(end)) return null;
  if (!Number.isNaN(start) && (start < 0 || start >= size)) return null;

  const resolvedStart = Number.isNaN(start) ? Math.max(0, size - end) : start;
  const resolvedEnd = Number.isNaN(end) ? size - 1 : Math.min(end, size - 1);

  if (resolvedStart > resolvedEnd) return null;
  return { start: resolvedStart, end: resolvedEnd };
};

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.get<{ Querystring: StreamQuery }>(
    `/${API_PREFIX}`,
    {
      schema: streamSchema,
      exposeHeadRoute: false,
    },
    async (req, reply) => {
      try {
        const { path: rawPath, url: rawUrl, authorization } = req.query;
        const filePath = rawPath ?? '';
        const url = rawUrl ?? '';

        if (!isStrEmpty(filePath)) {
          // 本地文件流：仅允许绝对路径，防止目录穿越
          if (!isAbsolute(filePath)) {
            return reply.code(400).send({ code: -1, msg: 'path must be an absolute path', data: null });
          }

          const stat = statSync(filePath, { throwIfNoEntry: false });
          if (!stat || !stat.isFile()) {
            return reply.code(404).send({ code: -1, msg: 'file not found', data: null });
          }

          const size = stat.size;
          const contentType = mime.lookup(extname(filePath)) || 'application/octet-stream';
          reply.header('Content-Type', contentType).header('Accept-Ranges', 'bytes');

          const rangeHeader = req.headers.range;
          if (rangeHeader) {
            const range = parseRange(rangeHeader, size);
            if (!range) {
              return reply.code(416).header('Content-Range', `bytes */${size}`).send();
            }

            const { start, end } = range;
            return reply
              .code(206)
              .header('Content-Range', `bytes ${start}-${end}/${size}`)
              .header('Content-Length', end - start + 1)
              .send(createReadStream(filePath, { start, end }));
          }

          return reply.header('Content-Length', size).send(createReadStream(filePath));
        }

        if (!isStrEmpty(url)) {
          // 远程 url 代理：透传 Range 与鉴权头，供 WebDAV 等受保护源使用
          if (!isHttp(url)) {
            return reply.code(400).send({ code: -1, msg: 'invalid url', data: null });
          }

          const headers: Record<string, string> = {};
          const rangeHeader = req.headers.range;
          if (rangeHeader) headers.Range = rangeHeader;
          if (authorization) headers.Authorization = authorization;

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

          return reply.code(status ?? 200).send(stream);
        }

        const { smb, smbPath } = req.query;
        if (!isStrEmpty(smb) && !isStrEmpty(smbPath)) {
          // SMB 共享文件流：smb 为 base64 编码的连接配置 json
          let smbConfig: { server: string; share: string; username?: string; password?: string; domain?: string };
          try {
            smbConfig = JSON.parse(Buffer.from(smb!, 'base64').toString('utf8'));
          } catch {
            return reply.code(400).send({ code: -1, msg: 'invalid smb config', data: null });
          }

          if (!smbConfig?.server || !smbConfig?.share) {
            return reply.code(400).send({ code: -1, msg: 'smb server and share are required', data: null });
          }

          const { default: SMB2 } = await import('@marsaud/smb2');
          const client = new SMB2({
            share: `\\\\${smbConfig.server}\\${smbConfig.share}`,
            username: smbConfig.username ?? '',
            password: smbConfig.password ?? '',
            domain: smbConfig.domain ?? '',
          });

          try {
            const remotePath = smbPath!;
            const contentType = mime.lookup(extname(remotePath)) || 'application/octet-stream';
            reply.header('Content-Type', contentType).header('Accept-Ranges', 'bytes');

            // stat 不含 size，通过 createReadStream 的 fileSize 探测文件大小
            const probe = await client.createReadStream(remotePath);
            const size = probe?.fileSize ?? 0;
            probe.destroy();

            const rangeHeader = req.headers.range;
            if (rangeHeader && size > 0) {
              const range = parseRange(rangeHeader, size);
              if (!range) {
                return reply.code(416).header('Content-Range', `bytes */${size}`).send();
              }

              const { start, end } = range;
              const stream = await client.createReadStream(remotePath, { start, end });
              stream.on('close', () => client.disconnect());
              return reply
                .code(206)
                .header('Content-Range', `bytes ${start}-${end}/${size}`)
                .header('Content-Length', end - start + 1)
                .send(stream);
            }

            // 无 Range 或无法获知大小：整体流式返回
            const stream = await client.createReadStream(remotePath);
            if (size > 0) reply.header('Content-Length', size);
            stream.on('close', () => client.disconnect());
            return reply.send(stream);
          } catch (error) {
            client.disconnect();
            throw error;
          }
        }

        return reply.code(400).send({ code: -1, msg: 'path, url or smb is required', data: null });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
