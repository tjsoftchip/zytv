/**
 * lx userApi 适配器 —— 把 type=userApi 的自定义源包装为 IMusicSourceAdapter。
 *
 * 能力边界（lx userApi 契约）：仅 musicUrl/lyric 两个动作（pic 为封面），
 * 不提供搜索——搜索由 lx 内置 SDK 承担。因此本适配器只实现 getSongUrl/
 * getLyric；search 返回空列表（调用方应提示"该源不支持搜索"）。
 *
 * 惰性化：首次被 songUrl/lyric 命中时才拉取脚本 URL 并初始化 vm 沙箱，
 * 成功后缓存 runtime 复用；拉取/执行失败返回可读错误。
 */
import type {
  IMusicCustomSource,
  IMusicLyric,
  IMusicSong,
  IMusicSongUrl,
  IMusicSourceAdapter,
  MusicQuality,
} from '@shared/types/music';

import { getMusicAdapter, registerMusicAdapter } from '../registry';
import { normalizeSourceUrl } from '../url';
import type { IUserApiRuntime } from './runtime';
import { initUserApiRuntime, normalizeUserApiLyric, normalizeUserApiUrl } from './runtime';

/** runtime 缓存（自定义源 id → { 歌曲 id → … } 无需；直接缓存运行时） */
const runtimeCache = new Map<string, IUserApiRuntime>();

const SCRIPT_FETCH_TIMEOUT = 30_000;

/** 拉取脚本（默认 30s 超时；先做 github blob → raw 归一化），失败抛可读错误 */
async function fetchUserApiScript(api: string): Promise<string> {
  const normalized = normalizeSourceUrl(api);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCRIPT_FETCH_TIMEOUT);
  try {
    const resp = await fetch(normalized, { signal: controller.signal });
    if (!resp.ok) throw new Error(`script fetch failed: HTTP ${resp.status}`);
    return await resp.text();
  } finally {
    clearTimeout(timer);
  }
}

export type { IUserApiRuntime };

/** 惰性初始化某自定义 userApi 源；成功返回 true，失败抛错 */
export async function ensureUserApiRuntime(source: IMusicCustomSource): Promise<IUserApiRuntime> {
  const cached = runtimeCache.get(source.id);
  if (cached) return cached;

  const script = await fetchUserApiScript(source.api);
  const runtime = await initUserApiRuntime(script);
  runtimeCache.set(source.id, runtime);
  return runtime;
}

/** 按自定义源构建 adapter 并注册到 registry（重复注册返回 false） */
export function registerUserApiAdapter(source: IMusicCustomSource): boolean {
  if (source.type !== 'userApi') return false;
  // 已注册则跳过
  if (getMusicAdapter(source.id)) return false;

  const adapter: IMusicSourceAdapter = {
    async getSongUrl(song: IMusicSong, quality: MusicQuality): Promise<IMusicSongUrl> {
      const runtime = await ensureUserApiRuntime(source);
      const result = await runtime.bridge.request({
        source: song.source,
        action: 'musicUrl',
        // 脚本按 lx MusicInfo 语义取 musicInfo.hash ?? musicInfo.songmid：
        // songmid 语义=歌曲 id（内置源 id 即平台 songmid）；hash 透传（酷狗 FileHash 等）
        info: { type: quality, musicInfo: { ...song, songmid: song.id } },
      });
      return { url: normalizeUserApiUrl(result), quality };
    },
    async getLyric(song: IMusicSong): Promise<IMusicLyric> {
      const runtime = await ensureUserApiRuntime(source);
      const result = await runtime.bridge.request({
        source: song.source,
        action: 'lyric',
        info: { musicInfo: song },
      });
      return normalizeUserApiLyric(result);
    },
    search: async () => ({ list: [], total: 0, page: 1, pageSize: 20 }),
  };

  registerMusicAdapter(source.id, adapter, source.name ?? source.id);
  return true;
}

/** 失效缓存并注销 adapter（删除/停用自定义源时调用） */
export function unregisterUserApiAdapter(id: string): void {
  runtimeCache.delete(id);
  // registry 无 remove API：保留内存注册即可（删除后 search/url 不会再命中该 id）
}
