/**
 * MusicFree 插件运行时 —— 在 Node vm 中执行 MusicFree 插件（CommonJS 编译产物）。
 *
 * 契约（以未混淆插件 suno.js / webdav.js 实证）：
 * - 插件为 webpack/CJS 产物：`require('axios')`/`require('webdav')` 取依赖，
 *   末尾 `module.exports = { platform, version, srcUrl, cacheControl, search,
 *   getMediaSource, getLyric, getTopLists, getTopListDetail, userVariables, ... }`
 * - search(query, page, type) → { isEnd, data: MusicItem[] }，type 常为 'music'
 * - getMediaSource(musicItem) → { url, headers? }（取播放地址）
 * - getLyric(musicItem) → { rawLrc }（LRC 文本）
 * - MusicItem: { id, title, artist, album, artwork, duration, url?, ... }
 * - 宿主面：`env`（可空，脚本须容错）、require('axios') 需宿主提供
 */
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { createContext, runInContext } from 'node:vm';

import { loggerService } from '@logger';
import type { IMusicLyric, IMusicSearchPage, IMusicSong, IMusicSongUrl, MusicQuality } from '@shared/types/music';

/** 沙箱 require 白名单：axios 由真实模块提供（缺失时回退内置 shim） */
const REQUIRE_WHITELIST = new Set([
  'axios',
  'axios/lib/axios',
  'webdav',
  'cheerio',
  'dayjs',
  'qs',
  'iconv-lite',
  'crypto-js',
  'he',
  'lodash',
  'md5',
  'buffer',
  'big-integer',
]);

/** MusicFree MusicItem（search/getTopListDetail 返回的歌曲项） */
export interface IMusicFreeItem {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  artwork?: string;
  duration?: number;
  url?: string;
  rawLrc?: string;
  [key: string]: unknown;
}

/** MusicFree 插件导出 */
export interface IMusicFreePluginExports {
  platform?: string;
  version?: string;
  srcUrl?: string;
  author?: string;
  description?: string;
  /** 搜索：query/page/type('music') → { isEnd, data } */
  search?: (
    query: string,
    page: number,
    type: string,
  ) => Promise<{ isEnd: boolean; data: IMusicFreeItem[] } | IMusicFreeItem[]>;
  /** 取播放地址 */
  getMediaSource?: (
    musicItem: IMusicFreeItem,
    quality?: string,
  ) => Promise<{ url?: string; headers?: Record<string, string> }>;
  /** 取歌词 */
  getLyric?: (musicItem: IMusicFreeItem) => Promise<{ rawLrc?: string }>;
}

export interface IMusicFreeRuntime {
  info: { platform: string; version?: string; author?: string; description?: string };
  search: (keyword: string, page: number) => Promise<IMusicSearchPage>;
  getSongUrl: (song: IMusicSong, quality: MusicQuality) => Promise<IMusicSongUrl>;
  getLyric: (song: IMusicSong) => Promise<IMusicLyric>;
}

/**
 * 原始 MusicItem 服务端缓存（platform:id → item）。搜索时写入，取流/歌词时回传完整
 * 字段（aid/bvid/cid/primaryKey 等 MusicFree 扩展字段）——play 请求只带 source+id，
 * raw 无法经 HTTP 回传，只能靠本缓存。上限 + FIFO 淘汰防内存膨胀。
 */
const RAW_ITEM_CACHE = new Map<string, IMusicFreeItem>();
const RAW_ITEM_CACHE_MAX = 2000;

function rememberRawItem(platform: string, id: string, item: IMusicFreeItem): void {
  const key = `${platform}:${id}`;
  RAW_ITEM_CACHE.set(key, item);
  if (RAW_ITEM_CACHE.size > RAW_ITEM_CACHE_MAX) {
    const oldest = RAW_ITEM_CACHE.keys().next().value;
    if (oldest) RAW_ITEM_CACHE.delete(oldest);
  }
}

function getRawItem(platform: string, id: string): IMusicFreeItem | undefined {
  return RAW_ITEM_CACHE.get(`${platform}:${id}`);
}

/**
 * lx 音质档位 → MusicFree 插件 quality。MusicFree 协议 quality 语义为
 * low/standard/high/super（官方示例插件按此 switch 取值），与 lx 的 128k/320k/flac/wav
 * 体系不同，直传会让 switch 落空导致插件拿不到播放地址。
 */
const QUALITY_TO_MUSICFREE: Record<MusicQuality, string> = {
  '128k': 'standard',
  '320k': 'high',
  flac: 'super',
  wav: 'super',
};

/** 简易 axios 兼容（仅 get/post/request，基于 undici fetch），供插件 require('axios') */
function createAxiosShim() {
  const baseFetch = async (
    url: string,
    opts: { method?: string; params?: Record<string, unknown>; data?: unknown; headers?: Record<string, string> } = {},
  ) => {
    const method = opts.method?.toUpperCase() ?? 'GET';
    const params = opts.params as Record<string, string> | undefined;
    const fullUrl = params ? `${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams(params).toString()}` : url;
    const headers = { ...(opts.headers ?? {}) };
    let body: BodyInit | undefined;
    if (opts.data !== undefined) {
      headers['content-type'] = headers['content-type'] ?? 'application/json';
      body = typeof opts.data === 'string' ? opts.data : JSON.stringify(opts.data);
    }
    const resp = await fetch(fullUrl, { method, headers, body });
    const text = await resp.text();
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {
      // 非 JSON 保持文本
    }
    return { data, status: resp.status, statusText: resp.statusText, headers: Object.fromEntries(resp.headers) };
  };

  return {
    get: (
      url: string,
      config?: { params?: Record<string, unknown>; headers?: Record<string, string>; timeout?: number },
    ) => baseFetch(url, { method: 'GET', params: config?.params, headers: config?.headers }),
    post: (
      url: string,
      data?: unknown,
      config?: { headers?: Record<string, string>; params?: Record<string, unknown>; timeout?: number },
    ) => baseFetch(url, { method: 'POST', data, headers: config?.headers, params: config?.params }),
    request: baseFetch,
  };
}

/**
 * 在 vm 中按 CommonJS 包装执行插件脚本，返回运行时。
 * require 白名单：axios 优先真实模块（缺失回退内置 shim）；白名单内的其余
 * 模块经 createRequire 加载真实 node_modules 实现；白名单外抛"依赖不支持"。
 */
export async function initMusicFreeRuntime(script: string): Promise<IMusicFreeRuntime> {
  const nodeRequire = createRequire(import.meta.url);

  const requireShim = (spec: string): unknown => {
    if (!REQUIRE_WHITELIST.has(spec)) {
      throw new Error(`MusicFree 插件依赖不支持: require('${spec}')`);
    }
    if (spec === 'buffer') return { Buffer };
    if (spec === 'axios' || spec === 'axios/lib/axios') {
      try {
        return nodeRequire('axios');
      } catch {
        return createAxiosShim();
      }
    }
    try {
      return nodeRequire(spec);
    } catch (error) {
      throw new Error(
        `MusicFree 插件依赖加载失败(未安装): require('${spec}') — ${(error as Error)?.message ?? String(error)}`,
      );
    }
  };

  const exportsHolder: Record<string, unknown> = {};
  const moduleObj = { exports: exportsHolder };
  // 插件 console shim：log/info/debug 静音（避免大对象刷屏）；error/warn 输出单行摘要到 logger（便于诊断插件问题）
  const summarize = (args: unknown[]): string =>
    args
      .map((a) => (typeof a === 'string' ? a : (JSON.stringify(a)?.slice(0, 200) ?? String(a))))
      .join(' ')
      .slice(0, 500);
  const consoleShim: Pick<Console, 'log' | 'info' | 'warn' | 'error' | 'debug'> = {
    log: (...args: unknown[]) => void args,
    info: (...args: unknown[]) => void args,
    debug: (...args: unknown[]) => void args,
    warn: (...args: unknown[]) => loggerService.warn(`[plugin] ${summarize(args)}`),
    error: (...args: unknown[]) => loggerService.error(`[plugin] ${summarize(args)}`),
  };
  const sandboxGlobal = {
    module: moduleObj,
    exports: exportsHolder,
    require: requireShim,
    env: undefined, // MusicFree userVariables（webdav 等需用户变量；未配置时脚本应自行容错）
    console: consoleShim,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    fetch,
    URLSearchParams,
    URL,
    Buffer,
    TextEncoder,
    TextDecoder,
    btoa: (data: string) => Buffer.from(data, 'binary').toString('base64'),
    atob: (data: string) => Buffer.from(data, 'base64').toString('binary'),
    crypto,
  };

  const context = createContext(sandboxGlobal);
  const wrapped = `(function (require, module, exports) {\n${script}\n})`;
  // 函数体 eval：顶层 return 不会中断，module.exports 赋值生效
  runInContext(wrapped, context, { timeout: 15_000 }).call(sandboxGlobal, requireShim, moduleObj, exportsHolder);

  const plugin = (moduleObj.exports ?? exportsHolder) as IMusicFreePluginExports;
  if (!plugin || typeof plugin !== 'object') {
    throw new Error('MusicFree 插件未导出有效对象（module.exports）');
  }

  const platform = plugin.platform ?? 'musicfree';
  const info = { platform, version: plugin.version, author: plugin.author, description: plugin.description };

  const toSong = (item: IMusicFreeItem): IMusicSong => ({
    id: String(item.id),
    name: item.title ?? '',
    singer: item.artist ?? '',
    albumName: item.album,
    picUrl: item.artwork,
    source: platform,
    interval: typeof item.duration === 'number' ? formatDuration(item.duration) : undefined,
  });

  const search = async (keyword: string, page: number): Promise<IMusicSearchPage> => {
    if (typeof plugin.search !== 'function') {
      return { list: [], total: 0, page, pageSize: 20 };
    }
    const raw = await plugin.search(keyword, page, 'music');
    const list = Array.isArray(raw) ? raw : (raw?.data ?? []);
    // 缓存原始 MusicItem：取流/歌词回传完整字段（aid/bvid/cid 等），play 请求只带 id
    for (const item of list) rememberRawItem(platform, String(item.id), item);
    return {
      list: list.map(toSong),
      total: 0,
      page,
      pageSize: list.length,
    };
  };

  const getSongUrl = async (song: IMusicSong, quality: MusicQuality): Promise<IMusicSongUrl> => {
    if (typeof plugin.getMediaSource !== 'function') {
      throw new TypeError(`插件 ${platform} 未实现 getMediaSource`);
    }
    // 优先回传搜索时缓存的原始 MusicItem（含 aid/bvid/cid 等扩展字段）；未命中回退最小 item
    const cached = getRawItem(platform, song.id);
    const item: IMusicFreeItem = cached ?? {
      id: song.id,
      title: song.name,
      artist: song.singer,
      album: song.albumName,
    };
    // lx 音质 → MusicFree quality 映射；映射档不可用（抛错/无 url）时回退 standard
    const mapped = QUALITY_TO_MUSICFREE[quality] ?? 'super';
    let result: { url?: string; headers?: Record<string, string> } | undefined;
    let lastError: Error | undefined;
    try {
      result = await plugin.getMediaSource(item, mapped);
    } catch (error) {
      lastError = error as Error;
    }
    if (!result?.url && mapped !== 'standard') {
      try {
        result = await plugin.getMediaSource(item, 'standard');
      } catch (error) {
        lastError ??= error as Error;
      }
    }
    const url = result?.url ?? (song as IMusicSong & { url?: string }).url;
    if (!url) {
      if (lastError) throw lastError;
      throw new Error(`插件 ${platform} 未返回播放地址`);
    }
    const headers = result?.headers && Object.keys(result.headers).length ? result.headers : undefined;
    return { url, quality, headers };
  };

  const getLyric = async (song: IMusicSong): Promise<IMusicLyric> => {
    if (typeof plugin.getLyric !== 'function') {
      return { lyric: '' };
    }
    // 与取流一致：优先回传缓存中的原始 MusicItem
    const cached = getRawItem(platform, song.id);
    const item: IMusicFreeItem = cached ?? { id: song.id, title: song.name, artist: song.singer };
    const result = await plugin.getLyric(item);
    return { lyric: result?.rawLrc ?? '', tlyric: null, rlyric: null };
  };

  return { info, search, getSongUrl, getLyric };
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
