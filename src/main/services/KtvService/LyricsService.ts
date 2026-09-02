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
 * 从 LRCLIB 搜索候选歌词，并按专辑匹配 + 时长差排序（对应上游 lrclib_candidates）。
 */
export async function lrclibCandidates(target: ILyricsSearchTarget): Promise<IKtvLrclibCandidate[]> {
  const { title, artist, album, durationSecs } = target;

  if (!title || artist === UNKNOWN_ARTIST) {
    return [];
  }

  logger.debug(`[lrclib] Searching: "${title}" by "${artist}" (${durationSecs}s, album="${album}")`);

  const params = new URLSearchParams({ track_name: title, artist_name: artist });
  let results: IKtvLrclibCandidate[];
  try {
    const { data } = await import('@main/utils/request').then((m) =>
      m.request.request({
        url: `${LRCLIB_SEARCH_URL}?${params.toString()}`,
        method: 'GET',
        headers: { 'User-Agent': 'zyfun-ktv/1.0' },
      }),
    );
    results = Array.isArray(data) ? data : [];
  } catch (error) {
    logger.warn(`[lrclib] Search request failed: ${(error as Error).message}`);
    return [];
  }

  // 上游过滤：plain_lyrics 非空 或 synced_lyrics 非空
  const filtered = results.filter((r) => (r.plain_lyrics ?? '').trim() !== '' || (r.synced_lyrics ?? '').trim() !== '');

  const albumLower = album.toLowerCase();
  filtered.sort((a, b) => {
    const albumBonusA = a.album_name.toLowerCase() === albumLower ? 0 : 5_000;
    const albumBonusB = b.album_name.toLowerCase() === albumLower ? 0 : 5_000;
    const durationPenaltyA = Math.round(Math.abs(a.duration_secs - durationSecs) * 10);
    const durationPenaltyB = Math.round(Math.abs(b.duration_secs - durationSecs) * 10);
    return albumBonusA + durationPenaltyA - (albumBonusB + durationPenaltyB);
  });

  return filtered
    .map((r) => {
      const lines = (r.plain_lyrics ?? '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l !== '');
      // 空 synced 归一化为 null，前端将 "has LRC" 视为简单存在性检查
      const synced = (r.synced_lyrics ?? '').trim() ? r.synced_lyrics : null;
      if (lines.length === 0 && synced === null) {
        return null;
      }
      return { ...r, lines, synced_lyrics: synced };
    })
    .filter((r): r is IKtvLrclibCandidate => r !== null);
}
