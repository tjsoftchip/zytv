/**
 * 歌词服务 —— 移植自 Nightingale `app-core/src/lyrics.rs`：
 * - 将解析后的 LRC 构建为 transcript JSON（build_lrc_transcript）
 * - LRCLIB 候选搜索（lrclib_candidates）
 */

import { loggerService } from '@logger';
import { LOG_MODULE } from '@shared/config/logger';
import type { IKtvLrclibCandidate, IKtvTranscript } from '@shared/types/ktv';

import type { IKtvLrcSegment } from './lrc';

const logger = loggerService.withContext(LOG_MODULE.KTV);

const LRCLIB_SEARCH_URL = 'https://lrclib.net/api/search';

/** 与上游一致：未知歌手时不做搜索 */
export const UNKNOWN_ARTIST = 'Unknown Artist';

export interface ILyricsSearchTarget {
  title: string;
  artist: string;
  album: string;
  durationSecs: number;
}

/**
 * 构建 LRC 来源的 transcript（对应上游 build_lrc_transcript）。
 * language 未知时保持 null，避免后续被误当作强制对齐语言覆盖。
 */
export function buildLrcTranscript(
  parsed: IKtvLrcSegment[],
  options: { language: string | null; key: string | null; tempo: number; noStems: boolean },
): IKtvTranscript {
  return {
    language: options.language,
    source: 'lrc',
    key: options.key,
    tempo: options.tempo,
    no_stems: options.noStems,
    segments: parsed,
  };
}

/**
 * 归一化 LRCLIB 候选（API 返回 camelCase：trackName/albumName/duration/
 * plainLyrics/syncedLyrics）。做双写兼容：优先 snake_case，缺失回退 camelCase，
 * 避免上游/版本差异导致全部结果被过滤为空。
 */
const normalizeCandidate = (raw: unknown): IKtvLrclibCandidate | null => {
  const r = (raw ?? {}) as Record<string, unknown>;
  const track_name = String(r.track_name ?? r.trackName ?? '');
  const artist_name = String(r.artist_name ?? r.artistName ?? '');
  const album_name = String(r.album_name ?? r.albumName ?? '');
  const duration_secs = Number(r.duration_secs ?? r.duration ?? 0) || 0;
  const plain = String(r.plain_lyrics ?? r.plainLyrics ?? '');
  const synced = String(r.synced_lyrics ?? r.syncedLyrics ?? '');

  // 上游过滤：plain_lyrics 非空 或 synced_lyrics 非空
  if (plain.trim() === '' && synced.trim() === '') {
    return null;
  }
  const lines = plain
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');
  // 空 synced 归一化为 null，前端将 "has LRC" 视为简单存在性检查
  const syncedLyrics = synced.trim() ? synced : null;
  if (lines.length === 0 && syncedLyrics === null) {
    return null;
  }
  return {
    track_name,
    artist_name,
    album_name,
    duration_secs,
    lines,
    synced_lyrics: syncedLyrics,
    plain_lyrics: plain,
  };
};

/**
 * 从文件名风格 title 拆出（歌名, 歌手）搜索候选。
 * 本地文件常无元数据标签（artist=Unknown Artist），但文件名多为
 * `歌名_歌手` / `歌名 - 歌手` / `歌手 - 歌名` 风格（如 `痴心绝对_李圣杰`）。
 * 返回去重候选；artist 为 '' 表示不限歌手。
 */
const splitTitleArtist = (title: string, artist: string): Array<{ title: string; artist: string }> => {
  const out: Array<{ title: string; artist: string }> = [];
  const push = (t: string, a: string) => {
    const tt = t.trim();
    const aa = a.trim();
    if (tt && !out.some((x) => x.title === tt && x.artist === aa)) {
      out.push({ title: tt, artist: aa });
    }
  };

  // 已知歌手：直接用原样（title 可能仍带后缀，但保留原始值最稳）
  if (artist && artist !== UNKNOWN_ARTIST) {
    push(title, artist);
    push(title, '');
    return out;
  }

  // artist 未知：优先拆 `歌名_歌手`（中文下载站常见命名）
  const under = title.lastIndexOf('_');
  if (under > 0) {
    push(title.slice(0, under), title.slice(under + 1));
    push(title.slice(0, under), '');
    return out;
  }
  // 再试 `歌名 - 歌手` / `歌手 - 歌名`
  const dash = title.lastIndexOf(' - ');
  if (dash > 0) {
    push(title.slice(0, dash), title.slice(dash + 3));
    push(title.slice(dash + 3), title.slice(0, dash));
  }
  push(title, '');
  return out;
};

/**
 * 从 LRCLIB 搜索候选歌词，并按专辑匹配 + 时长差排序（对应上游 lrclib_candidates）。
 * artist 为 Unknown Artist（本地文件无标签）时不再直接放弃：先从文件名风格
 * title 拆歌手做多组候选搜索，命中即返回；全部失败再退化为仅歌名搜索。
 */
export async function lrclibCandidates(target: ILyricsSearchTarget): Promise<IKtvLrclibCandidate[]> {
  const { title, artist, album, durationSecs } = target;

  if (!title) {
    return [];
  }

  const doSearch = async (t: string, a: string): Promise<IKtvLrclibCandidate[]> => {
    logger.debug(`[lrclib] Searching: "${t}" by "${a || '(any)'}"`);
    const params = new URLSearchParams({ track_name: t });
    if (a) params.set('artist_name', a);
    let rawResults: unknown[];
    try {
      const { data } = await import('@main/utils/request').then((m) =>
        m.request.request({
          url: `${LRCLIB_SEARCH_URL}?${params.toString()}`,
          method: 'GET',
          headers: { 'User-Agent': 'zyfun-ktv/1.0' },
        }),
      );
      rawResults = Array.isArray(data) ? data : [];
    } catch (error) {
      logger.warn(`[lrclib] Search request failed: ${(error as Error).message}`);
      return [];
    }
    return rawResults.map((r) => normalizeCandidate(r)).filter((r): r is IKtvLrclibCandidate => r !== null);
  };

  // 依次尝试各候选组合，首个非空结果即采用（避免 LRCLIB 对部分组合零命中）
  let results: IKtvLrclibCandidate[] = [];
  for (const cand of splitTitleArtist(title, artist)) {
    results = await doSearch(cand.title, cand.artist);
    if (results.length > 0) break;
  }

  const albumLower = album.toLowerCase();
  results.sort((a, b) => {
    const albumBonusA = a.album_name.toLowerCase() === albumLower ? 0 : 5_000;
    const albumBonusB = b.album_name.toLowerCase() === albumLower ? 0 : 5_000;
    const durationPenaltyA = Math.round(Math.abs(a.duration_secs - durationSecs) * 10);
    const durationPenaltyB = Math.round(Math.abs(b.duration_secs - durationSecs) * 10);
    return albumBonusA + durationPenaltyA - (albumBonusB + durationPenaltyB);
  });

  return results;
}
