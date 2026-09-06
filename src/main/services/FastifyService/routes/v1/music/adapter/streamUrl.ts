/**
 * 音乐流 URL 解析（独立模块，避免从路由模块导出函数被 routes/index.ts 的
 * glob 误注册为 Fastify 插件——历史上曾把 getCachedSongStreamUrl 当插件
 * 执行导致 Fastify 启动失败）。music 路由与 ServerPlayerService 共用。
 */
import { registerMusicFreePlugin } from './musicfree';
import { getMusicAdapter } from './registry';
import { listCustomSources } from './store';
import { registerUserApiAdapter } from './userApi';

/** 流式代理源 URL 短缓存（TTL 5min，上限 1000 条，超限淘汰过期条目） */
const STREAM_URL_CACHE = new Map<string, { url: string; headers?: Record<string, string>; expiresAt: number }>();
const STREAM_CACHE_TTL = 5 * 60_000;
const STREAM_CACHE_MAX = 1000;

function evictExpiredCache(): void {
  if (STREAM_URL_CACHE.size < STREAM_CACHE_MAX) return;
  const now = Date.now();
  for (const [key, entry] of STREAM_URL_CACHE) {
    if (entry.expiresAt <= now) STREAM_URL_CACHE.delete(key);
  }
  while (STREAM_URL_CACHE.size >= STREAM_CACHE_MAX) {
    const first = STREAM_URL_CACHE.keys().next().value;
    if (first) STREAM_URL_CACHE.delete(first);
    else break;
  }
}

/**
 * 解析源适配器：内置注册表优先；未命中时尝试把自定义源（type=userApi /
 * musicfree）惰性注册（拉取脚本 + vm 沙箱执行），供 search/songUrl/lyric 使用。
 */
export async function resolveMusicAdapter(sourceId: string) {
  if (typeof sourceId !== 'string') {
    return undefined;
  }
  let adapter = getMusicAdapter(sourceId);
  if (adapter) return adapter;
  const custom = (await listCustomSources()).find((s) => s.id === sourceId || s.name === sourceId);
  if (custom?.type === 'userApi') {
    registerUserApiAdapter(custom);
    // 注册 key 是 custom.id（而非可能为名称的 sourceId），必须用 custom.id 取回
    adapter = getMusicAdapter(custom.id);
  } else if (custom?.type === 'musicfree') {
    await registerMusicFreePlugin(custom.id, custom.api, custom.name);
    adapter = getMusicAdapter(custom.id);
  }
  return adapter;
}

/**
 * 解析并缓存流式 URL（复用同一解析链路：解析源/headers/受限检测全走已验证路径）。
 * 同一 source+id 的 Range 续传/seek 须命中同一签名 URL。
 */
export async function getCachedSongStreamUrl(
  source: string,
  id: string,
  quality: string,
  resolve?: string,
): Promise<{ key: string; stream: { url: string; headers?: Record<string, string>; expiresAt: number } }> {
  const key = `${source}:${id}:${quality}:${resolve ?? ''}`;
  const hit = STREAM_URL_CACHE.get(key);
  if (hit && hit.expiresAt > Date.now()) return { key, stream: hit };
  evictExpiredCache();
  const resolver =
    resolve && resolve !== source ? await resolveMusicAdapter(resolve) : await resolveMusicAdapter(source);
  if (!resolver) throw new Error(`解析源 ${resolve ?? source} 尚未接入`);
  const song = { id, name: '', singer: '', source, hash: undefined } as import('@shared/types/music').IMusicSong;
  const result = await resolver.getSongUrl(song, quality as import('@shared/types/music').MusicQuality);
  const stream = { url: result.url, headers: result.headers, expiresAt: Date.now() + STREAM_CACHE_TTL };
  STREAM_URL_CACHE.set(key, stream);
  return { key, stream };
}
