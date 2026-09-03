import { homedir } from 'node:os';

import { readDirFaster } from '@main/utils/file';
import type { ListDirsQuery } from '@server/schemas/v1/file/list-dirs';
import { listDirsSchema } from '@server/schemas/v1/file/list-dirs';
import type { FastifyPluginAsync } from 'fastify';

const API_PREFIX = 'file';

/**
 * GET /api/v1/file/list-dirs —— 列出指定路径的直接子目录。
 *
 * 桌面模式目录浏览走 Electron IPC（FS_DIR_READ）；TV/Web（浏览器访问
 * Server 模式）无 IPC，bridge.readDir 降级走此 HTTP 端点。
 * depth=0 仅当前层（与 IPC 侧 readDirFaster 语义一致）。
 */
const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.get<{ Querystring: ListDirsQuery }>(
    `/${API_PREFIX}/list-dirs`,
    {
      schema: listDirsSchema,
    },
    async (req, reply) => {
      try {
        const { path, depth = 0, directoriesOnly = true } = req.query;
        const target = path?.trim() || homedir();

        // 与 IPC 侧 FS_DIR_READ 一致：directoriesOnly 转成 exclude 回调
        const exclude = directoriesOnly ? (_p: string, isDirectory: boolean) => !isDirectory : undefined;
        const entries = await readDirFaster(target, depth, exclude);

        // 过滤掉目标路径自身（fdir 会包含 root），返回纯子目录列表
        const dirs = entries
          .map((p) => p.replace(/[\\/]+$/, ''))
          .filter((p) => p !== target && p !== `${target}/`)
          .sort((a, b) => a.localeCompare(b));

        return reply.code(200).send({ code: 0, msg: 'ok', data: { path: target, dirs } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
