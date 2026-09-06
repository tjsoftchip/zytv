/**
 * 自定义源健康检测 —— 逐个探测已启用自定义源的有效性。
 * - musicfree 插件：真实跑一次 search（网络/执行错误即无效，空结果算有效）
 * - userApi 脚本：拉脚本 + vm init 成功即有效（脚本级可用性）
 * - http：执行引擎未接入，跳过不判无效
 * autoDisable=true 时无效源自动置 isActive=false 并持久化（源不可用不再占用列表）。
 */
import { registerMusicFreePlugin } from './musicfree';
import { getMusicAdapter } from './registry';
import { listCustomSources, updateCustomSource } from './store';
import { ensureUserApiRuntime } from './userApi';

export interface IMusicSourceCheckResult {
  id: string;
  name: string;
  type: 'musicfree' | 'userApi' | 'http';
  ok: boolean;
  message: string;
  autoStopped: boolean;
}

const PROBE_KEYWORD = '源检测无效词';
const PROBE_TIMEOUT = 25_000;

/** 超时包裹：超时视为检测失败（避免坏源长时间挂起） */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('检测超时（25s）')), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** 检测单个源（不持久化，由调用方决定是否停用） */
async function probeSource(
  id: string,
  type: 'musicfree' | 'userApi' | 'http',
  api: string,
  name: string,
): Promise<{ ok: boolean; message: string }> {
  if (type === 'http') {
    return { ok: true, message: 'HTTP 执行引擎未接入，跳过检测' };
  }
  try {
    if (type === 'musicfree') {
      await registerMusicFreePlugin(id, api, name);
      const adapter = getMusicAdapter(id);
      if (!adapter?.search) return { ok: false, message: '插件未注册 search' };
      // 探测搜索能力
      let searchResult;
      try {
        searchResult = await withTimeout(adapter.search(PROBE_KEYWORD, 1, 1), PROBE_TIMEOUT);
      } catch (error) {
        return { ok: false, message: `搜索探测失败: ${(error as Error)?.message ?? String(error)}` };
      }
      const songs = searchResult?.list ?? [];
      if (!songs.length) return { ok: true, message: '搜索返回空结果（插件可用但无匹配）' };
      // 探测播放能力：取搜索结果第一首的播放地址
      if (adapter.getSongUrl) {
        try {
          const songUrl = await withTimeout(adapter.getSongUrl(songs[0], '128k'), PROBE_TIMEOUT);
          if (!songUrl?.url) return { ok: false, message: '取流返回空地址（能搜不能播）' };
          return { ok: true, message: '搜索+播放探测通过' };
        } catch (error) {
          return { ok: false, message: `取流探测失败（能搜不能播）: ${(error as Error)?.message ?? String(error)}` };
        }
      }
      return { ok: true, message: '搜索探测通过（未实现取流）' };
    }
    // userApi：脚本拉取 + vm init 成功即认为可用（无搜索能力，不做取流探测）
    const source = (await listCustomSources()).find((s) => s.id === id);
    if (!source) return { ok: false, message: '源不存在' };
    await withTimeout(ensureUserApiRuntime(source), PROBE_TIMEOUT);
    return { ok: true, message: '脚本初始化通过' };
  } catch (error) {
    return { ok: false, message: (error as Error)?.message ?? String(error) };
  }
}

/** 检测已启用自定义源（sourceId 缺省为全量）；autoDisable=true 时无效源自动停用并持久化 */
export async function checkCustomSources(autoDisable: boolean, sourceId?: string): Promise<IMusicSourceCheckResult[]> {
  const sources = await listCustomSources();
  const results: IMusicSourceCheckResult[] = [];
  for (const s of sources) {
    if (!s.isActive) continue; // 已停用不重复检测
    if (sourceId && s.id !== sourceId && s.name !== sourceId) continue;
    const { ok, message } = await probeSource(s.id, s.type, s.api, s.name);
    let autoStopped = false;
    if (!ok && autoDisable) {
      await updateCustomSource(s.id, { isActive: false });
      autoStopped = true;
    }
    results.push({ id: s.id, name: s.name, type: s.type, ok, message, autoStopped });
  }
  return results;
}
