/**
 * MusicFree 插件适配器 —— 订阅展开 + 插件源注册。
 *
 * MusicFree 订阅清单形如 { plugins: [{ name, url }] }（yuanli.json / musicfree.json），
 * 每个 url 指向一个平台插件 JS（CJS 产物）。本模块负责：
 * 1. fetch 订阅 → 展开 plugins 列表；
 * 2. 惰性：拉取插件脚本 → initMusicFreeRuntime → 包成 IMusicSourceAdapter 注册到 registry
 *    （id 使用插件 URL 的稳定哈希，便于重复注册去重/幂等）。
 *
 * 能力：search（MusicFree 插件自带，闭环关键）+ getSongUrl（getMediaSource）+ getLyric。
 */
import { createHash } from 'node:crypto';

import type {
  IMusicCustomSource,
  IMusicLyric,
  IMusicSong,
  IMusicSongUrl,
  IMusicSourceAdapter,
  MusicQuality,
} from '@shared/types/music';

import { getMusicAdapter, registerMusicAdapter } from '../registry';
import { upsertCustomSource } from '../store';
import { normalizeSourceUrl } from '../url';
import { registerUserApiAdapter } from '../userApi';
import type { IMusicFreeRuntime } from './runtime';
import { initMusicFreeRuntime } from './runtime';

const SCRIPT_FETCH_TIMEOUT = 30_000;

/** 订阅清单结构（MusicFree 插件订阅） */
export interface IMusicFreeSubscription {
  plugins?: Array<{ name?: string; url: string }>;
}

/** 插件 URL 稳定 id（去重/幂等注册） */
export function musicFreeSourceId(url: string): string {
  return `mfm_${createHash('sha1').update(url).digest('hex').slice(0, 12)}`;
}

/** 展开订阅清单 → [{ id, name, url }] */
export async function expandMusicFreeSubscription(
  subscriptionUrl: string,
): Promise<Array<{ id: string; name: string; url: string }>> {
  const normalized = normalizeSourceUrl(subscriptionUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCRIPT_FETCH_TIMEOUT);
  let body: string;
  try {
    const resp = await fetch(normalized, { signal: controller.signal });
    if (!resp.ok) throw new Error(`订阅拉取失败: HTTP ${resp.status}`);
    body = await resp.text();
  } finally {
    clearTimeout(timer);
  }
  const parsed = JSON.parse(body) as IMusicFreeSubscription;
  const plugins = parsed?.plugins ?? [];
  if (!Array.isArray(plugins) || !plugins.length)
    throw new Error('订阅清单为空或格式不识别（期望 { plugins: [{ name, url }] }）');
  return plugins.map((p) => ({ id: musicFreeSourceId(p.url), name: p.name ?? p.url, url: normalizeSourceUrl(p.url) }));
}

const runtimeCache = new Map<string, IMusicFreeRuntime>();

/** 拉取插件脚本（默认 30s 超时；先做 github blob → raw 归一化） */
async function fetchPluginScript(url: string): Promise<string> {
  const normalized = normalizeSourceUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCRIPT_FETCH_TIMEOUT);
  try {
    const resp = await fetch(normalized, { signal: controller.signal });
    if (!resp.ok) throw new Error(`插件脚本拉取失败: HTTP ${resp.status}`);
    return await resp.text();
  } finally {
    clearTimeout(timer);
  }
}

/** 惰性初始化插件运行时并缓存 */
async function ensureMusicFreeRuntime(url: string): Promise<IMusicFreeRuntime> {
  const cached = runtimeCache.get(url);
  if (cached) return cached;
  const script = await fetchPluginScript(url);
  const runtime = await initMusicFreeRuntime(script);
  runtimeCache.set(url, runtime);
  return runtime;
}

/** 注册单个插件为源（重复注册跳过），返回是否新注册；name 为订阅中的插件展示名 */
export async function registerMusicFreePlugin(id: string, url: string, name?: string): Promise<boolean> {
  if (getMusicAdapter(id)) return false;

  const adapter: IMusicSourceAdapter = {
    async search(keyword: string, page: number, pageSize: number) {
      const runtime = await ensureMusicFreeRuntime(url);
      const result = await runtime.search(keyword, page);
      return { list: result.list, total: result.total, page, pageSize };
    },
    async getSongUrl(song: IMusicSong, quality: MusicQuality): Promise<IMusicSongUrl> {
      const runtime = await ensureMusicFreeRuntime(url);
      return runtime.getSongUrl(song, quality);
    },
    async getLyric(song: IMusicSong): Promise<IMusicLyric> {
      const runtime = await ensureMusicFreeRuntime(url);
      return runtime.getLyric(song);
    },
  };

  registerMusicAdapter(id, adapter, name ?? id);
  return true;
}

/** 逐条持久化并注册插件清单；返回新注册/已存在数量与失败明细 */
async function registerPlugins(
  plugins: Array<{ id: string; name: string; url: string }>,
): Promise<{ registered: number; skipped: number; failed: Array<{ name: string; url: string; message: string }> }> {
  const result = { registered: 0, skipped: 0, failed: [] as Array<{ name: string; url: string; message: string }> };

  for (const p of plugins) {
    try {
      await upsertMusicFreeSource(p.id, p.url, p.name);
      const isNew = await registerMusicFreePlugin(p.id, p.url, p.name);
      if (isNew) result.registered += 1;
      else result.skipped += 1;
    } catch (error) {
      result.failed.push({ name: p.name, url: p.url, message: (error as Error)?.message ?? String(error) });
    }
  }
  return result;
}

/** 一键：订阅 URL → 展开、逐条持久化并注册；返回新注册/已存在数量与失败明细 */
export async function importMusicFreeSubscription(
  subscriptionUrl: string,
): Promise<{ registered: number; skipped: number; failed: Array<{ name: string; url: string; message: string }> }> {
  const plugins = await expandMusicFreeSubscription(subscriptionUrl);
  return registerPlugins(plugins);
}

/** 持久化单个 MusicFree 插件源（幂等：同 id 更新 name/isActive） */
export async function upsertMusicFreeSource(id: string, url: string, name?: string): Promise<void> {
  const doc: IMusicCustomSource = {
    id,
    name: name ?? url,
    type: 'musicfree',
    api: url,
    isActive: true,
    createdAt: Date.now(),
  };
  await upsertCustomSource(doc);
}

/** 拉取文本（github blob → raw 归一化；30s 超时） */
async function fetchSourceText(rawUrl: string): Promise<string> {
  const url = normalizeSourceUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCRIPT_FETCH_TIMEOUT);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) throw new Error(`源拉取失败: HTTP ${resp.status}`);
    return await resp.text();
  } finally {
    clearTimeout(timer);
  }
}

/** 探测单个脚本的类型：MusicFree 插件（自带搜索）| lx userApi（仅 URL 解析）| null */
export function detectScriptKind(text: string): 'musicfree' | 'userApi' | null {
  const head = text.slice(0, 4000);
  if (/\bmodule\.exports\b|\bgetMediaSource\b|\bsupportedSearchType\b/.test(head)) return 'musicfree';
  if (/\bglobalThis\.lx\b|\bwindow\.lx\b|EVENT_NAMES|currentScriptInfo/.test(head)) return 'userApi';
  return null;
}

/** 脚本头部 @name 提取（单源展示名） */
function extractScriptName(text: string, fallbackUrl: string): string {
  return /\/\/\s*\*\s*@name\s+([^\n]+)/i.exec(text)?.[1]?.trim() ?? fallbackUrl.split('/').pop() ?? fallbackUrl;
}

/** lx userApi 稳定 id（按 url 哈希） */
export function userApiSourceId(url: string): string {
  return `ua_${createHash('sha1').update(url).digest('hex').slice(0, 12)}`;
}

/** 持久化单个 lx userApi 源并注册（幂等） */
export async function upsertUserApiSource(url: string, name?: string): Promise<boolean> {
  const id = userApiSourceId(url);
  const doc: IMusicCustomSource = {
    id,
    name: name ?? url,
    type: 'userApi',
    api: url,
    isActive: true,
    createdAt: Date.now(),
  };
  await upsertCustomSource(doc);
  return registerUserApiAdapter(doc);
}

export interface IImportDetail {
  name: string;
  url: string;
  kind: 'musicfree' | 'userApi';
  message?: string;
}

/** 导入结果（kind 与明细） */
export interface IMusicImportResult {
  kind: 'subscription' | 'aggregate' | 'musicfree' | 'userApi';
  registered: number;
  skipped: number;
  failed: Array<{ name: string; url: string; message: string }>;
  details?: IImportDetail[];
}

/**
 * 文本级统一导入：给定已抓取的文本（URL 或本地文件内容），自动判别格式并注册
 * （全部持久化到 musicSources，重启后由 restore 恢复）。支持四种形态：
 * ① MusicFree 订阅清单（JSON { plugins: [...] }）
 * ② lx/通用聚合清单（JSON 数组或 { sources|list|items|apis: [...] }，逐条探测类型）
 * ③ 单个 MusicFree 插件脚本（CJS module.exports，自带搜索）
 * ④ 单个 lx userApi 脚本（globalThis.lx，仅 URL/歌词解析）
 */
export async function importMusicSourceText(text: string, url = ''): Promise<IMusicImportResult> {
  // ①/② JSON：先看 plugins 订阅，再看通用数组键
  let parsedJson: any = null;
  try {
    parsedJson = JSON.parse(text);
  } catch {
    // 非 JSON，按单脚本探测
  }
  if (parsedJson && typeof parsedJson === 'object') {
    const plugins: Array<{ name?: string; url?: string }> | undefined = parsedJson.plugins;
    if (Array.isArray(plugins) && plugins.length) {
      const result = await registerPlugins(
        plugins
          .filter((p) => p?.url)
          .map((p) => ({
            id: musicFreeSourceId(normalizeSourceUrl(p.url!)),
            name: p.name ?? p.url!,
            url: normalizeSourceUrl(p.url!),
          })),
      );
      return { kind: 'subscription', ...result };
    }
    // 通用聚合清单：找数组键
    const arrKey = ['sources', 'list', 'items', 'apis', 'data', 'content'].find(
      (k) => Array.isArray(parsedJson?.[k]) && (parsedJson[k] as unknown[]).length,
    );
    if (arrKey) {
      const items = parsedJson[arrKey] as Array<{ name?: string; url?: string; api?: string; type?: string }>;
      const result = { registered: 0, skipped: 0, failed: [] as Array<{ name: string; url: string; message: string }> };
      const details: IImportDetail[] = [];
      for (const item of items) {
        const itemUrl = normalizeSourceUrl(item?.url ?? item?.api ?? '');
        const itemName = item?.name ?? itemUrl.split('/').pop() ?? itemUrl;
        if (!itemUrl) {
          result.failed.push({
            name: itemName,
            url: String(item?.url ?? item?.api ?? ''),
            message: '清单条目缺少 url',
          });
          continue;
        }
        try {
          const scriptText = await fetchSourceText(itemUrl);
          const kind = detectScriptKind(scriptText);
          if (kind === 'musicfree') {
            const id = musicFreeSourceId(itemUrl);
            await upsertMusicFreeSource(id, itemUrl, itemName);
            const isNew = await registerMusicFreePlugin(id, itemUrl, itemName);
            if (isNew) result.registered += 1;
            else result.skipped += 1;
            details.push({ name: itemName, url: itemUrl, kind: 'musicfree' });
          } else if (kind === 'userApi') {
            const realName = extractScriptName(scriptText, itemName);
            const isNew = await upsertUserApiSource(itemUrl, realName);
            if (isNew) result.registered += 1;
            else result.skipped += 1;
            details.push({ name: realName, url: itemUrl, kind: 'userApi' });
          } else {
            throw new Error('无法识别的源格式（非 MusicFree 插件也非 lx userApi 脚本）');
          }
        } catch (error) {
          const message = (error as Error)?.message ?? String(error);
          result.failed.push({ name: itemName, url: itemUrl, message });
          details.push({ name: itemName, url: itemUrl, kind: 'userApi', message });
        }
      }
      return { kind: 'aggregate', ...result, details };
    }
  }

  // ③/④ 单脚本判别
  const kind = detectScriptKind(text);
  if (kind === 'musicfree') {
    const id = musicFreeSourceId(url);
    try {
      await upsertMusicFreeSource(id, url);
      const isNew = await registerMusicFreePlugin(id, url);
      return { kind: 'musicfree', registered: isNew ? 1 : 0, skipped: isNew ? 0 : 1, failed: [] };
    } catch (error) {
      return {
        kind: 'musicfree',
        registered: 0,
        skipped: 0,
        failed: [{ name: url, url, message: (error as Error)?.message ?? String(error) }],
      };
    }
  }
  if (kind === 'userApi') {
    try {
      const name = extractScriptName(text, url);
      const isNew = await upsertUserApiSource(url, name);
      return { kind: 'userApi', registered: isNew ? 1 : 0, skipped: isNew ? 0 : 1, failed: [] };
    } catch (error) {
      return {
        kind: 'userApi',
        registered: 0,
        skipped: 0,
        failed: [{ name: url, url, message: (error as Error)?.message ?? String(error) }],
      };
    }
  }

  return {
    kind: 'userApi',
    registered: 0,
    skipped: 0,
    failed: [{ name: url, url, message: '无法识别的源格式（非 MusicFree 订阅/插件，也非 lx userApi 脚本）' }],
  };
}

/** URL 统一源导入入口：抓取文本后按内容判别并注册（持久化；github blob 自动归一化） */
export async function importMusicSourceUrl(rawUrl: string): Promise<IMusicImportResult> {
  const url = normalizeSourceUrl(rawUrl);
  const text = await fetchSourceText(url);
  return importMusicSourceText(text, url);
}
