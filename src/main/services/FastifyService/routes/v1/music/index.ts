import { Buffer } from 'node:buffer';

import { dbService } from '@main/services/DbService';
import { request as mainRequest } from '@main/utils/request';
import type {
  MusicBangQuery,
  MusicKtvDownloadBody,
  MusicLyricQuery,
  MusicPlaylistAddBody,
  MusicPlaylistCreateBody,
  MusicPlaylistRemoveBody,
  MusicPlaylistRemoveSongsBody,
  MusicSearchQuery,
  MusicSongUrlQuery,
  MusicSourceAddBody,
  MusicSourceCheckQuery,
  MusicSourceDeleteBody,
  MusicSourcePutBody,
  MusicSourcePutParams,
  MusicStreamQuery,
  MusicSubscriptionImportBody,
} from '@server/schemas/v1/music';
import {
  musicBangSchema,
  musicKtvDownloadSchema,
  musicLyricSchema,
  musicPlaylistAddSchema,
  musicPlaylistCreateSchema,
  musicPlaylistListSchema,
  musicPlaylistRemoveSchema,
  musicPlaylistRemoveSongsSchema,
  musicSearchSchema,
  musicSongUrlSchema,
  musicSourceAddSchema,
  musicSourceCheckSchema,
  musicSourceDeleteSchema,
  musicSourcePutSchema,
  musicSourcesSchema,
  musicStreamSchema,
  musicSubscriptionImportSchema,
} from '@server/schemas/v1/music';
import type { IMusicSong, MusicQuality } from '@shared/types/music';
import type { FastifyPluginAsync } from 'fastify';

import { registerBuiltinAdapters } from './adapter/builtin';
import { kgBangSongs, kwBangSongs } from './adapter/builtin/kwkg';
import { mgBangSongs } from './adapter/builtin/mg';
import { wyBangSongs } from './adapter/builtin/wy';
import { checkCustomSources } from './adapter/check';
import { importMusicSourceUrl } from './adapter/musicfree';
import {
  addSongToPlaylist,
  createPlaylist,
  listPlaylists,
  removePlaylist,
  removeSongsFromPlaylist,
} from './adapter/playlist';
import { getMusicAdapter, listMusicSourceMeta } from './adapter/registry';
import { restoreCustomMusicSources } from './adapter/restore';
import { addCustomSource, listCustomSources, removeCustomSources, updateCustomSource } from './adapter/store';

const API_PREFIX = 'music';

// 内置源（kw/kg 搜索）在路由装载时幂等注册，保证 /music/source 与搜索立即可用
registerBuiltinAdapters();

// 流式 URL 解析（缓存 + 受限检测）在独立模块实现，避免从路由模块导出函数被
// routes/index.ts 的 glob 误注册为 Fastify 插件（历史上曾导致启动失败）
import { getCachedSongStreamUrl, resolveMusicAdapter } from './adapter/streamUrl';

/**
 * /api/v1/music/* —— 在线音乐源协议出口（形态 B：与 lx-music 协议级融合，
 * 不整仓引入其代码；平台源实现经 adapter/registry 注册后即可被三端访问）。
 * 源管理：内置平台源（builtin，随实现批次接入）+ 用户自定义聚合源
 * （custom：userApi/http 配置，持久化于 tbl_setting.musicSources）。
 */
const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  // 启动恢复：从设置库把已启用的自定义源（musicfree/userApi）接回 registry（容错，失败不阻断路由）
  try {
    const { restored, failed } = await restoreCustomMusicSources();
    if (restored > 0) fastify.log.info(`[music] 恢复自定义源 ${restored} 个`);
    for (const f of failed) fastify.log.warn(`[music] 恢复源 ${f.name} 失败: ${f.message}`);
  } catch (error) {
    fastify.log.warn(`[music] 自定义源恢复失败: ${(error as Error)?.message ?? String(error)}`);
  }

  // GET /api/v1/music/source —— 源列表（内置 + 自定义），供设置页"音乐"分区
  fastify.get<{ Reply: { code: number; msg: string; data: unknown } }>(
    `/${API_PREFIX}/source`,
    { schema: musicSourcesSchema },
    async (_req, reply) => {
      try {
        const custom = await listCustomSources();
        return reply.code(200).send({
          code: 0,
          msg: 'ok',
          data: { builtin: listMusicSourceMeta(), custom },
        });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // GET /api/v1/music/source/check?auto=1 —— 自定义源健康检测；auto=1 时无效源自动停用
  fastify.get<{ Querystring: MusicSourceCheckQuery }>(
    `/${API_PREFIX}/source/check`,
    { schema: musicSourceCheckSchema },
    async (req, reply) => {
      try {
        const autoDisable = req.query?.auto === '1';
        const results = await checkCustomSources(autoDisable, req.query?.source);
        return reply.code(200).send({ code: 0, msg: 'ok', data: results });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // POST /api/v1/music/source —— 新增自定义聚合源（musicfree/userApi/http）
  fastify.post<{ Body: MusicSourceAddBody }>(
    `/${API_PREFIX}/source`,
    { schema: musicSourceAddSchema },
    async (req, reply) => {
      try {
        const { name, type, api, ext, isActive } = req.body;
        const doc = await addCustomSource({ name, type, api, ext, isActive });
        return reply.code(200).send({ code: 0, msg: 'ok', data: doc });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // PUT /api/v1/music/source/:id —— 更新自定义源（改名/地址/启停）
  fastify.put<{ Params: MusicSourcePutParams; Body: MusicSourcePutBody }>(
    `/${API_PREFIX}/source/:id`,
    { schema: musicSourcePutSchema },
    async (req, reply) => {
      try {
        const { id } = req.params;
        const doc = await updateCustomSource(id, req.body ?? {});
        if (!doc) {
          return reply.code(200).send({ code: -1, msg: `自定义源 ${id} 不存在`, data: null });
        }
        return reply.code(200).send({ code: 0, msg: 'ok', data: doc });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // DELETE /api/v1/music/source —— 删除自定义源（body.id 缺省清空全部）
  fastify.delete<{ Body: MusicSourceDeleteBody }>(
    `/${API_PREFIX}/source`,
    { schema: musicSourceDeleteSchema },
    async (req, reply) => {
      try {
        const { id } = req.body ?? {};
        const removed = await removeCustomSources(id ?? []);
        return reply.code(200).send({ code: 0, msg: 'ok', data: removed });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // POST /api/v1/music/subscription —— 统一源导入（MusicFree 订阅 / 单插件 JS / lx userApi JS）
  fastify.post<{ Body: MusicSubscriptionImportBody }>(
    `/${API_PREFIX}/subscription`,
    { schema: musicSubscriptionImportSchema },
    async (req, reply) => {
      try {
        const { url } = req.body;
        const result = await importMusicSourceUrl(url);
        return reply.code(200).send({ code: 0, msg: 'ok', data: result });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // GET /api/v1/music/bang?source=kw&bang=<榜单id> —— 平台榜单歌曲（主界面歌单数据源）
  fastify.get<{ Querystring: MusicBangQuery }>(
    `/${API_PREFIX}/bang`,
    { schema: musicBangSchema },
    async (req, reply) => {
      try {
        const { source, bang, pageSize } = req.query;
        const size = Number.parseInt(pageSize ?? '20', 10) || 20;
        const bangFn =
          source === 'kg' ? kgBangSongs : source === 'mg' ? mgBangSongs : source === 'wy' ? wyBangSongs : kwBangSongs;
        const data = await bangFn(bang, size);
        return reply.code(200).send({ code: 0, msg: 'ok', data });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // GET /api/v1/music/playlist —— 自定义歌单（收藏）列表
  fastify.get(`/${API_PREFIX}/playlist`, { schema: musicPlaylistListSchema }, async (_req, reply) => {
    try {
      const playlists = await listPlaylists();
      return reply.code(200).send({ code: 0, msg: 'ok', data: { playlists } });
    } catch (error) {
      fastify.log.error(error);
      return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
    }
  });

  // POST /api/v1/music/playlist/songs —— 收藏歌曲到歌单（缺省默认收藏；source:id 去重）
  fastify.post<{ Body: MusicPlaylistAddBody }>(
    `/${API_PREFIX}/playlist/songs`,
    { schema: musicPlaylistAddSchema },
    async (req, reply) => {
      try {
        const { id, song } = req.body;
        const added = await addSongToPlaylist(song, id);
        const playlist = await listPlaylists();
        const target = playlist.find((p) => p.id === (id ?? '__favorites__'));
        return reply.code(200).send({ code: 0, msg: 'ok', data: { added, total: target?.songs.length ?? 0 } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // DELETE /api/v1/music/playlist/songs —— 从歌单移除歌曲（keys 为空数组=清空）
  fastify.delete<{ Body: MusicPlaylistRemoveSongsBody }>(
    `/${API_PREFIX}/playlist/songs`,
    { schema: musicPlaylistRemoveSongsSchema },
    async (req, reply) => {
      try {
        const { id, keys } = req.body;
        const removed = await removeSongsFromPlaylist(keys, id);
        return reply.code(200).send({ code: 0, msg: 'ok', data: { removed } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // POST /api/v1/music/playlist —— 新建自定义歌单（重名返回 code -1）
  fastify.post<{ Body: MusicPlaylistCreateBody }>(
    `/${API_PREFIX}/playlist`,
    { schema: musicPlaylistCreateSchema },
    async (req, reply) => {
      try {
        const doc = await createPlaylist(req.body.name.trim());
        if (!doc) return reply.code(200).send({ code: -1, msg: 'duplicated', data: null });
        return reply.code(200).send({ code: 0, msg: 'ok', data: doc });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // DELETE /api/v1/music/playlist —— 删除自定义歌单（默认收藏不可删）
  fastify.delete<{ Body: MusicPlaylistRemoveBody }>(
    `/${API_PREFIX}/playlist`,
    { schema: musicPlaylistRemoveSchema },
    async (req, reply) => {
      try {
        const removed = await removePlaylist(req.body.id);
        return reply.code(200).send({ code: 0, msg: 'ok', data: { removed } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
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
        const adapters = source
          ? [{ id: source, adapter: await resolveMusicAdapter(source) }]
          : // 全站搜索：对所有已接入源并行聚合（每源失败仅记日志并跳过）
            listMusicSourceMeta()
              .filter((s) => !s.disabled)
              .map((s) => ({ id: s.id, adapter: getMusicAdapter(s.id) }))
              .filter((x) => x.adapter);
        let lastError: Error | null = null;
        const merged: IMusicSong[] = [];
        // 全站：并行发起；单源：顺序执行以保持"首个非空即返回"语义
        if (source) {
          const [{ id, adapter }] = adapters;
          if (!adapter) {
            return reply.code(200).send({ code: -1, msg: `源 ${source} 尚未接入`, data: null });
          }
          try {
            const result = await adapter.search(keyword, pageNum, pageSize);
            if (result?.list?.length) {
              return reply.code(200).send({ code: 0, msg: 'ok', data: result });
            }
          } catch (error) {
            lastError = error as Error;
            fastify.log.error(`[music] search source ${id} failed: ${(error as Error)?.message ?? String(error)}`);
          }
        } else {
          const settled = await Promise.allSettled(
            adapters.map(({ id, adapter }) =>
              adapter!.search(keyword, 1, pageSize).then((r) => ({ id, list: r?.list ?? [] })),
            ),
          );
          for (const item of settled) {
            if (item.status === 'fulfilled') {
              merged.push(...item.value.list);
            } else {
              lastError = item.reason as Error;
              fastify.log.error(
                `[music] search source failed: ${(item.reason as Error)?.message ?? String(item.reason)}`,
              );
            }
          }
          if (merged.length) {
            return reply
              .code(200)
              .send({ code: 0, msg: 'ok', data: { list: merged, total: merged.length, page: pageNum, pageSize } });
          }
        }
        // 指定了 source 且该源失败 → 给前端可读提示（code -1 由拦截器转抛）
        if (source && lastError) {
          return reply.code(200).send({ code: -1, msg: `源 ${source} 搜索失败: ${lastError.message}`, data: null });
        }
        return reply.code(200).send({ code: 0, msg: 'ok', data: { list: [], total: 0, page: pageNum, pageSize } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // GET /api/v1/music/songUrl?source=&id=&quality=&resolve=
  fastify.get<{ Querystring: MusicSongUrlQuery }>(
    `/${API_PREFIX}/songUrl`,
    { schema: musicSongUrlSchema },
    async (req, reply) => {
      try {
        const { source, id, quality, resolve } = req.query;
        // 解析源 = resolve（lx userApi 聚合源等）或歌曲自身搜索源；歌曲平台语义保持 source/id
        const resolver =
          resolve && resolve !== source ? await resolveMusicAdapter(resolve) : await resolveMusicAdapter(source);
        if (!resolver) {
          return reply.code(200).send({ code: -1, msg: `解析源 ${resolve ?? source} 尚未接入`, data: null });
        }
        const url = await resolver.getSongUrl(
          { id, name: '', singer: '', source } as IMusicSong,
          (quality ?? '320k') as MusicQuality,
        );
        return reply.code(200).send({ code: 0, msg: 'ok', data: url });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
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
        const adapter = await resolveMusicAdapter(source);
        if (!adapter) {
          return reply.code(200).send({ code: -1, msg: `源 ${source} 尚未接入`, data: null });
        }
        const lyric = await adapter.getLyric({ id, name: '', singer: '', source } as IMusicSong);
        return reply.code(200).send({ code: 0, msg: 'ok', data: lyric });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );

  // GET /api/v1/music/stream?source=&id=&quality= —— 音频流式代理（audio src 直挂）
  // 服务端按 source+id 实时解析播放地址，带插件返回的防盗链 headers 请求源，
  // 透传客户端 Range（seek/续播），绕开浏览器跨域与 Referer 校验限制。
  fastify.get<{ Querystring: MusicStreamQuery }>(
    `/${API_PREFIX}/stream`,
    { schema: musicStreamSchema },
    async (req, reply) => {
      try {
        const { source, id, quality, resolve } = req.query;
        const { stream } = await getCachedSongStreamUrl(source, id, quality ?? '320k', resolve);

        const headers: Record<string, string> = {};
        if (stream.headers) Object.assign(headers, stream.headers);
        const rangeHeader = req.headers.range;
        if (rangeHeader) headers.Range = rangeHeader;

        const {
          data: body,
          status,
          headers: respHeaders,
        } = await mainRequest.request({
          url: stream.url,
          method: 'GET',
          responseType: 'stream',
          headers,
        });

        for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
          const value = respHeaders?.[name];
          if (value) reply.header(name, value);
        }
        return reply.code(status ?? 200).send(body);
      } catch (error) {
        const message = (error as Error)?.message ?? String(error);
        // 覆盖 "内置取流不可用" 与 "内置取流接口不可用"（kg 内置取流未实现，提示用户切源而非 500）
        if (message.includes('KW_RESTRICTED') || message.includes('内置取流')) {
          fastify.log.warn(`[music] stream: ${message}`);
          return reply.code(403).send({ code: -1, msg: message, data: null });
        }
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: message, data: null });
      }
    },
  );

  // POST /api/v1/music/ktv/download —— 下载歌曲音频到 KTV 曲库目录
  // 复用 stream 代理的解析链路（getCachedSongStreamUrl）：解析源/headers/受限检测全走已验证路径
  fastify.post<{ Body: MusicKtvDownloadBody }>(
    `/${API_PREFIX}/ktv/download`,
    { schema: musicKtvDownloadSchema },
    async (req, reply) => {
      try {
        const { source, id, filename } = req.body;
        // 兼容历史脏数据：早期 ktvLibraryPath 可能被存成数组，取首个元素
        const ktvPathRaw = await dbService.setting.getValue('ktvLibraryPath');
        const ktvPath = Array.isArray(ktvPathRaw) ? String(ktvPathRaw[0] ?? '') : String(ktvPathRaw ?? '');
        if (!ktvPath) {
          return reply.code(200).send({ code: -1, msg: 'KTV 曲库目录未配置', data: null });
        }
        // 复用 stream 代理解析链路（含受限检测，KW_RESTRICTED 等会在这里抛出）
        const { stream } = await getCachedSongStreamUrl(source, id, '320k');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 60_000);
        let audioBuffer: ArrayBuffer;
        try {
          const resp = await mainRequest.request({
            url: stream.url,
            method: 'GET',
            responseType: 'arraybuffer',
            headers: stream.headers ?? {},
            signal: controller.signal,
          });
          audioBuffer = resp.data;
        } finally {
          clearTimeout(timer);
        }
        const fs = await import('node:fs/promises');
        const path = await import('node:path');
        await fs.mkdir(ktvPath, { recursive: true });
        const safeFilename = filename.replace(/[\\/:*?"<>|]/g, '_');
        const filePath = path.join(ktvPath, safeFilename);
        await fs.writeFile(filePath, Buffer.from(audioBuffer) as unknown as Uint8Array);
        return reply.code(200).send({ code: 0, msg: 'ok', data: { path: filePath } });
      } catch (error) {
        fastify.log.warn(`[music] ktv/download: ${(error as Error)?.message ?? String(error)}`);
        return reply.code(200).send({ code: -1, msg: (error as Error)?.message ?? String(error), data: null });
      }
    },
  );
};

export default api;
