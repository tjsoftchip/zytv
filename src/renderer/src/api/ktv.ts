import { apiRequest as request } from '@/utils/request';

/** KTV 曲库 */

export function ktvScan(doc: { dir: string; force?: boolean }) {
  return request.request({
    url: `/v1/ktv/scan`,
    method: 'post',
    data: doc,
    timeout: 0,
  });
}

export function fetchKtvSongs(doc: { pageNum?: number; pageSize?: number; kw?: string; analyzed?: boolean }) {
  return request.request({
    url: `/v1/ktv/songs`,
    method: 'get',
    params: doc,
  });
}

/** 按 hash 取单曲（播放器直取，不依赖列表命中） */
export function fetchKtvSong(hash: string) {
  return request.request({
    url: `/v1/ktv/song/${encodeURIComponent(hash)}`,
    method: 'get',
  });
}

export function ktvAnalyze(doc: { hashes?: string[]; all?: boolean }) {
  return request.request({
    url: `/v1/ktv/analyze`,
    method: 'post',
    data: doc,
    timeout: 0,
  });
}

export function ktvCancelAnalysis(doc: { hashes?: string[]; all?: boolean }) {
  return request.request({
    url: `/v1/ktv/analysis/cancel`,
    method: 'post',
    data: doc,
  });
}

export function fetchKtvAnalysisStatus() {
  return request.request({
    url: `/v1/ktv/analysis`,
    method: 'get',
  });
}

export function fetchKtvReadiness() {
  return request.request({
    url: `/v1/ktv/readiness`,
    method: 'get',
  });
}

/** 一键初始化分析环境（venv 构建 + 分离模型下载，异步执行） */
export function ktvEnvInit() {
  return request.request({
    url: `/v1/ktv/env/init`,
    method: 'post',
    timeout: 0,
  });
}

/** 查询一键初始化进度（stage/pct/error） */
export function fetchKtvEnvStatus() {
  return request.request({
    url: `/v1/ktv/env/status`,
    method: 'get',
  });
}

/** 变调/变速播放路径解析（生成或命中缓存 stems + 缩放 transcript） */
export function ktvShift(doc: { hash: string; keyOffset?: number; tempo?: number }) {
  return request.request({
    url: `/v1/ktv/shift`,
    method: 'post',
    data: doc,
    timeout: 0,
  });
}

/** 歌词源（LRCLIB 搜索 / 编辑保存） */

/** 读取已保存歌词行 */
export function fetchKtvLyrics(hash: string) {
  return request.request({
    url: `/v1/ktv/lyrics/${encodeURIComponent(hash)}`,
    method: 'get',
  });
}

/** 保存歌词行（写入 {hash}.lyrics.json，供分析 align 模式使用；synced 为可选 LRC 播放高亮） */
export function saveKtvLyrics(doc: { hash: string; lines: string[]; synced?: string | null }) {
  return request.request({
    url: `/v1/ktv/lyrics/save`,
    method: 'post',
    data: doc,
  });
}

/** LRCLIB 候选搜索 */
export function searchKtvLyrics(doc: { hash: string }) {
  return request.request({
    url: `/v1/ktv/lyrics/search`,
    method: 'post',
    data: doc,
    timeout: 20_000,
  });
}

/** 读取 KTV 产物/歌词保存目录配置（dir = 生效目录, defaultDir = 默认, customDir = 自定义值） */
export function fetchKtvConfig() {
  return request.request({
    url: `/v1/ktv/config`,
    method: 'get',
  });
}

/** 设置 KTV 产物/歌词保存目录（空串 = 恢复默认 userData/ktv/songs） */
export function saveKtvConfig(doc: { dir: string }) {
  return request.request({
    url: `/v1/ktv/config`,
    method: 'post',
    data: doc,
  });
}

/** 清理单曲分析产物（stems/transcript，保留源音频与下载歌词），随后可重新分析 */
export function clearKtvArtifacts(hash: string) {
  return request.request({
    url: `/v1/ktv/artifacts/clear`,
    method: 'post',
    data: { hash },
  });
}
