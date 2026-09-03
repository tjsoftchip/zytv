import type { MusicLyricQuery, MusicSearchQuery, MusicSongUrlQuery } from '@server/schemas/v1/music';
import { musicLyricSchema, musicSearchSchema, musicSongUrlSchema, musicSourcesSchema } from '@server/schemas/v1/music';
import type { IMusicSong, MusicQuality } from '@shared/types/music';
import type { FastifyPluginAsync } from 'fastify';

import { getMusicAdapter, listMusicSourceMeta } from './adapter/registry';

const API_PREFIX = 'music';

/**
 * /api/v1/music/* —— 在线音乐源协议出口（形态 B：与 lx-music 协议级融合，
 * 不整仓引入其代码；平台源实现经 adapter/registry 注册后即可被三端访问）。
 */
const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  // GET /api/v1/music/source —— 源元信息列表（源管理/设置页）
  fastify.get<{ Reply: { code: number; msg: string; data: unknown } }>(
    `/${API_PREFIX}/source`,
    { schema: musicSourcesSchema },
    async (_req, reply) => {
      try {
        return reply.code(200).send({ code: 0, msg: 'ok', data: listMusicSourceMeta() });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/music/search?keyword=&source=&pageNum=&pageSize=
  fastify.get<{ Querystring: MusicSearchQuery }>(
    `/${API_PREFIX}/search`,
    { schema: musicSearchSchema },
    async (req, reply) => {
      try {
        const { keyword, source, pageNum, pageSize } = req.query;
        // source 缺省 → 依次查所有已接入源，首个非空即返回
        const wanted = source
          ? [source]
          : listMusicSourceMeta()
              .filter((s) => !s.disabled)
              .map((s) => s.id);
        for (const id of wanted) {
          const adapter = getMusicAdapter(id);
          if (!adapter) continue;
          const result = await adapter.search(keyword, pageNum, pageSize);
          if (result?.list?.length) {
            return reply.code(200).send({ code: 0, msg: 'ok', data: result });
          }
        }
        return reply.code(200).send({ code: 0, msg: 'ok', data: { list: [], total: 0, page: pageNum, pageSize } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/music/songUrl?source=&id=&quality=
  fastify.get<{ Querystring: MusicSongUrlQuery }>(
    `/${API_PREFIX}/songUrl`,
    { schema: musicSongUrlSchema },
    async (req, reply) => {
      try {
        const { source, id, quality } = req.query;
        const adapter = getMusicAdapter(source);
        if (!adapter) {
          return reply.code(200).send({ code: -1, msg: `源 ${source} 尚未接入`, data: null });
        }
        const url = await adapter.getSongUrl(
          { id, name: '', singer: '', source } as IMusicSong,
          (quality ?? '320k') as MusicQuality,
        );
        return reply.code(200).send({ code: 0, msg: 'ok', data: url });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/music/lyric?source=&id=
  fastify.get<{ Querystring: MusicLyricQuery }>(
    `/${API_PREFIX}/lyric`,
    { schema: musicLyricSchema },
    async (req, reply) => {
      try {
        const { source, id } = req.query;
        const adapter = getMusicAdapter(source);
        if (!adapter) {
          return reply.code(200).send({ code: -1, msg: `源 ${source} 尚未接入`, data: null });
        }
        const lyric = await adapter.getLyric({ id, name: '', singer: '', source } as IMusicSong);
        return reply.code(200).send({ code: 0, msg: 'ok', data: lyric });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
