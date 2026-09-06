/**
 * lx userApi 兼容运行时 —— 在 Node vm 沙箱中执行 lx-music 自定义源脚本。
 *
 * 契约（镜像 lx-music-desktop src/main/modules/userApi/）：
 * - 脚本头部块注释声明元信息（@name/@description/@version/@author/@homepage…）
 * - 宿主向脚本注入全局 `lx`：request(url, opts, cb)（needle 风格回调）、
 *   send(eventName, data)（inited=初始化完成并上报 sources）、
 *   on(eventName, handler)（request=宿主动作分发入口）、utils.crypto/buffer/zlib、
 *   currentScriptInfo / version('2.0.0') / env('desktop')
 * - 动作（宿主→脚本 events.request({ source, action, info })）仅定义三类：
 *   musicUrl → 返回播放地址字符串；lyric → 返回 { lyric, tlyric?, rlyric? }；
 *   pic → 返回封面地址字符串。搜索不在 userApi 契约内（lx 由内置 SDK 承担）。
 */
import { Buffer } from 'node:buffer';
import { createCipheriv, createHash, publicEncrypt, randomBytes } from 'node:crypto';
import { createContext, runInContext } from 'node:vm';
import { deflate, inflate } from 'node:zlib';

import type { IMusicLyric, MusicQuality } from '@shared/types/music';

/** 脚本头部注释解析结果 */
export interface IUserApiScriptInfo {
  name: string;
  description?: string;
  version?: string;
  author?: string;
  homepage?: string;
  rawScript: string;
}

/** 上报的源能力（lx 真实 inited 结构：Record<平台id, {name,type,actions,qualitys}>） */
export interface IUserApiSourceReport {
  /** 平台 id（kw/kg/tx/wy/mg…） */
  source: string;
  name?: string;
  type?: string;
  qualitys?: MusicQuality[];
  actions?: string[];
}

export interface IUserApiRequestPayload {
  source: string;
  action: 'musicUrl' | 'lyric' | 'pic' | string;
  info?: Record<string, unknown>;
}

/** 校验后的动作返回 */
type UserApiActionResult = string | IMusicLyric;

/** 请求/响应桥：宿主→脚本，脚本返回 Promise */
interface IUserApiBridge {
  request: (payload: IUserApiRequestPayload) => Promise<UserApiActionResult>;
}

const EVENT_NAMES = { request: 'request', inited: 'inited', updateAlert: 'updateAlert' };
const EVENT_INITED = EVENT_NAMES.inited;
const EVENT_REQUEST = EVENT_NAMES.request;

/** inited 上报数据：{ status, sources: { 平台: {name,type,actions,qualitys} } } → 归一为数组 */
function parseInitedSources(data: unknown): IUserApiSourceReport[] {
  const raw = ((data as { sources?: unknown })?.sources ?? {}) as Record<string, IUserApiSourceReport>;
  return Object.entries(raw).map(([source, report]) => ({
    source,
    name: report?.name,
    type: report?.type,
    qualitys: report?.qualitys,
    actions: report?.actions,
  }));
}

/** 解析脚本头部块注释（/^\/\*[\s\S]*?\*\//）中的元信息字段 */
export function parseUserApiScriptInfo(script: string): IUserApiScriptInfo {
  const header = /^\/\*[\s\S]*?\*\//.exec(script)?.[0] ?? '';
  const field = (key: string): string | undefined => {
    const match = new RegExp(`@${key}\\s+([^\\n*]+)`, 'i').exec(header);
    const value = match?.[1]?.trim();
    return value || undefined;
  };
  const name = field('name');
  return {
    name: name ?? `user_api_${Date.now()}`,
    description: field('description'),
    version: field('version'),
    author: field('author'),
    homepage: field('homepage') ?? field('update_url'),
    rawScript: script,
  };
}

/** 在 vm 沙箱执行脚本，等待 inited 上报；返回 { 源能力, 动作桥 } */
export interface IUserApiRuntime {
  info: IUserApiScriptInfo;
  sources: IUserApiSourceReport[];
  bridge: IUserApiBridge;
}

export async function initUserApiRuntime(script: string): Promise<IUserApiRuntime> {
  const info = parseUserApiScriptInfo(script);

  let initedResolve!: (sources: IUserApiSourceReport[]) => void;
  let requestHandler: ((payload: IUserApiRequestPayload) => Promise<UserApiActionResult>) | null = null;
  const initedPromise = new Promise<IUserApiSourceReport[]>((resolve) => {
    initedResolve = resolve;
  });

  /** needle 风格 HTTP：zytv 侧以 undici fetch 实现（超时 60s、响应体优先 JSON 解析） */
  const request = (
    url: string,
    opts: {
      method?: string;
      timeout?: number;
      headers?: Record<string, string>;
      body?: unknown;
      form?: Record<string, unknown>;
    } = {},
    callback: (err: Error | null, resp?: Record<string, unknown>, body?: unknown) => void,
  ): (() => void) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(opts.timeout || 60_000, 60_000));
    void (async () => {
      try {
        const headers = { ...(opts.headers ?? {}) };
        let body = opts.body as BodyInit | undefined;
        if (opts.form) {
          headers['content-type'] = 'application/x-www-form-urlencoded';
          body = new URLSearchParams(opts.form as Record<string, string>).toString();
        }
        const resp = await fetch(url, {
          method: opts.method?.toUpperCase() ?? 'GET',
          headers,
          body,
          signal: controller.signal,
        });
        const text = await resp.text();
        const parsed = (() => {
          try {
            return JSON.parse(text) as unknown;
          } catch {
            return text;
          }
        })();
        callback(
          null,
          { statusCode: resp.status, headers: Object.fromEntries(resp.headers), raw: text, body: parsed },
          parsed,
        );
      } catch (error) {
        callback(error as Error);
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => controller.abort();
  };

  const send = (eventName: string, data: unknown): Promise<void> => {
    // inited/updateAlert 均可上报；request 由宿主驱动不应由脚本主动 send
    if (eventName !== EVENT_INITED && eventName !== 'updateAlert')
      return Promise.reject(new Error(`The event is not supported: ${eventName}`));
    if (eventName === EVENT_INITED) {
      initedResolve(parseInitedSources(data));
    }
    return Promise.resolve();
  };

  const on = (
    eventName: string,
    handler: (payload: IUserApiRequestPayload) => Promise<UserApiActionResult>,
  ): Promise<void> => {
    if (eventName !== EVENT_REQUEST) return Promise.reject(new Error(`The event is not supported: ${eventName}`));
    requestHandler = handler;
    return Promise.resolve();
  };

  const sandboxGlobal = {
    lx: {
      EVENT_NAMES,
      request,
      send,
      on,
      utils: {
        crypto: {
          aesEncrypt: (buffer: Buffer, mode: string, key: Buffer, iv: Buffer) =>
            Buffer.concat([createCipheriv(mode, key, iv).update(buffer), createCipheriv(mode, key, iv).final()]),
          rsaEncrypt: (buffer: Buffer, key: string) => {
            const padded = Buffer.concat([Buffer.alloc(128 - buffer.length), buffer]);
            return publicEncrypt({ key, padding: 3 }, padded);
          },
          randomBytes,
          md5: (str: string) => createHash('md5').update(str).digest('hex'),
        },
        buffer: {
          from: (...args: Parameters<typeof Buffer.from>) => Buffer.from(...args),
          bufToString: (buf: Uint8Array | string, format: BufferEncoding) =>
            (typeof buf === 'string' ? Buffer.from(buf, 'binary') : Buffer.from(buf)).toString(format),
        },
        zlib: {
          inflate: (buf: Buffer) =>
            new Promise<Buffer>((resolve, reject) =>
              inflate(buf, (err, data) => (err ? reject(new Error(err.message)) : resolve(data))),
            ),
          deflate: (data: Buffer) =>
            new Promise<Buffer>((resolve, reject) =>
              deflate(data, (err, buf) => (err ? reject(new Error(err.message)) : resolve(buf))),
            ),
        },
      },
      currentScriptInfo: {
        name: info.name,
        description: info.description,
        version: info.version,
        author: info.author,
        homepage: info.homepage,
        rawScript: info.rawScript,
      },
      version: '2.0.0',
      env: 'desktop',
    },
    console,
    setTimeout,
    clearTimeout,
    Buffer,
    URLSearchParams,
  };

  const context = createContext(sandboxGlobal);
  runInContext(script, context, { timeout: 15_000 });

  // 等待脚本初始化（上报 sources）；无上报则给空源列表兜底
  const settled = await Promise.race([
    initedPromise,
    new Promise<IUserApiSourceReport[]>((resolve) => setTimeout(resolve, 10_000, [])),
  ]);

  const bridge: IUserApiBridge = {
    request: async (payload) => {
      if (!requestHandler) throw new Error('Request event is not defined');
      return requestHandler(payload);
    },
  };

  return { info, sources: settled, bridge };
}

/** 归一化：脚本返回的歌词对象需含 lyric 字符串（lx verifyLyricInfo 语义） */
export function normalizeUserApiLyric(result: unknown): IMusicLyric {
  const info = (result ?? {}) as { lyric?: unknown; tlyric?: unknown; rlyric?: unknown };
  if (typeof info.lyric !== 'string') throw new Error('failed: lyric is not string');
  return {
    lyric: info.lyric,
    tlyric: typeof info.tlyric === 'string' ? info.tlyric : null,
    rlyric: typeof info.rlyric === 'string' ? info.rlyric : null,
  };
}

/** 归一化：musicUrl/pic 返回 http(s) 地址字符串 */
export function normalizeUserApiUrl(result: unknown): string {
  if (typeof result !== 'string' || !/^https?:/.test(result)) throw new Error('failed: url is not http(s)');
  return result;
}
