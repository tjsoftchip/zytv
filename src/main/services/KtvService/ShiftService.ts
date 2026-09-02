/**
 * ShiftService —— 移植自 Nightingale `app-core/src/playback.rs`：
 * - 变体路径命名（variant_instrumental_path / variant_vocals_path / variant_transcript_path）
 * - 变调变速（rubberband 滤镜，ffmpeg 执行）
 * - transcript 时间戳缩放（tempo 变体时间轴缩放）
 * - 播放音频路径解析（get_audio_paths）
 *
 * 产物命名与上游一致，保证缓存可复用：
 *   {hash}_vocals_{key}_{tempo}.mp3 / {hash}_instrumental_{key}_{tempo}.mp3
 *   {hash}_transcript_{tempo}.json
 */

import { join } from 'node:path';

import { loggerService } from '@logger';
import { pathExist, readFile, saveFile } from '@main/utils/file';
import { HOME_BIN_PATH } from '@main/utils/path';
import { getBinaryName } from '@main/utils/process';
import { execAsync } from '@main/utils/shell';
import { LOG_MODULE } from '@shared/config/logger';
import type { IKtvAudioPaths, IKtvShiftResult, IKtvTranscript } from '@shared/types/ktv';

const logger = loggerService.withContext(LOG_MODULE.KTV);

/**
 * sanitize_key —— 与上游 cache.rs 一致：仅保留字母数字/#/b，其余转下划线。
 */
export const sanitizeKey = (key: string): string => {
  let out = '';
  for (const ch of key.trim()) {
    if (/[a-z0-9]/i.test(ch) || ch === '#' || ch === 'b') {
      out += ch;
    } else if (ch === ' ' || ch === '-' || ch === '_') {
      out += '_';
    }
  }
  const cleaned = out.replace(/^_+|_+$/g, '').replace(/_{2,}/g, '_');
  return cleaned || 'Unknown';
};

/**
 * normalize_tempo —— 与上游一致：非法值回退 1.0，保留 1 位小数。
 */
export const normalizeTempo = (tempo: number): number => {
  if (!Number.isFinite(tempo) || tempo <= 0) return 1.0;
  return Math.round(tempo * 10) / 10;
};

export const formatTempo = (tempo: number): string => normalizeTempo(tempo).toFixed(1);

/** 基础（未变调）音频路径 */
const instrumentalPath = (cache: string, hash: string) => join(cache, `${hash}_instrumental.mp3`);
const vocalsPath = (cache: string, hash: string) => join(cache, `${hash}_vocals.mp3`);

/** 变体（key+tempo）音频路径 */
const variantInstrumentalPath = (cache: string, hash: string, key: string, tempo: number) =>
  join(cache, `${hash}_instrumental_${sanitizeKey(key)}_${formatTempo(tempo)}.mp3`);
const variantVocalsPath = (cache: string, hash: string, key: string, tempo: number) =>
  join(cache, `${hash}_vocals_${sanitizeKey(key)}_${formatTempo(tempo)}.mp3`);

/** 变体 transcript 路径 */
const variantTranscriptPath = (cache: string, hash: string, tempo: number) =>
  join(cache, `${hash}_transcript_${formatTempo(tempo)}.json`);

/** 基础 transcript 路径 */
export const transcriptPath = (cache: string, hash: string) => join(cache, `${hash}_transcript.json`);

export interface IShiftSong {
  hash: string;
  /** 原始文件路径（no_stems 时作为播放源） */
  path: string;
  key: string | null;
  overrideKey: string | null;
  tempo: number;
  keyOffset: number;
  noStems: boolean;
}

/** 判断是否"原调原速"选择（与上游 is_base_original_selection 一致） */
export const isBaseOriginalSelection = (song: IShiftSong, key: string, tempo: number): boolean =>
  song.overrideKey == null && song.key === key && normalizeTempo(tempo) === 1.0;

/**
 * 执行 rubberband 变调/变速（ffmpeg 滤镜），与上游 run_rubberband_filter 一致。
 */
export const runRubberband = async (
  input: string,
  output: string,
  pitchRatio: number,
  tempoRatio: number,
): Promise<void> => {
  const ffmpeg = join(HOME_BIN_PATH, getBinaryName('ffmpeg'));
  const filter = `rubberband=pitch=${pitchRatio}:tempo=${tempoRatio}`;
  const cmd = `"${ffmpeg}" -y -i "${input}" -af "${filter}" -c:a libmp3lame -q:a 2 -v error "${output}"`;

  logger.debug(`[ktv] ffmpeg rubberband: ${cmd}`);
  try {
    await execAsync(cmd);
  } catch (error) {
    throw new Error(`ffmpeg rubberband failed: ${(error as Error).message}`);
  }
};

/** 并行处理人声+伴奏两个变体（上游 run_rubberband_pair_parallel 语义） */
const runRubberbandPair = async (
  sourceInst: string,
  targetInst: string,
  sourceVoc: string,
  targetVoc: string,
  pitchRatio: number,
  tempoRatio: number,
): Promise<void> => {
  await Promise.all([
    runRubberband(sourceInst, targetInst, pitchRatio, tempoRatio),
    runRubberband(sourceVoc, targetVoc, pitchRatio, tempoRatio),
  ]);
};

/**
 * 解析 key 的"规范 stems"（变体或 legacy），与上游 resolve_canonical_stems_for_key 一致。
 */
export const resolveCanonicalStemsForKey = async (
  cache: string,
  song: IShiftSong,
  key: string,
): Promise<{ instrumental: string; vocals: string }> => {
  const canonicalInst = variantInstrumentalPath(cache, song.hash, key, 1.0);
  const canonicalVoc = variantVocalsPath(cache, song.hash, key, 1.0);
  if ((await pathExist(canonicalInst)) && (await pathExist(canonicalVoc))) {
    return { instrumental: canonicalInst, vocals: canonicalVoc };
  }

  if (song.key === key) {
    const legacyInst = instrumentalPath(cache, song.hash);
    const legacyVoc = vocalsPath(cache, song.hash);
    if ((await pathExist(legacyInst)) && (await pathExist(legacyVoc))) {
      return { instrumental: legacyInst, vocals: legacyVoc };
    }
  }

  throw new Error(`Canonical stems for key '${key}' not found. Analyze the song first.`);
};

/**
 * 缩放 transcript 时间戳（上游 scale_transcript_timestamps）：factor = sourceTempo / targetTempo。
 * key 变化不影响时间轴；tempo 变化按比例缩放 start/end（段与词级）。
 */
export const scaleTranscriptTimestamps = (transcript: IKtvTranscript, factor: number): IKtvTranscript => {
  const scale = (v: number): number => (Number.isFinite(v) ? v * factor : v);

  return {
    ...transcript,
    segments: transcript.segments.map((segment) => ({
      ...segment,
      start: scale(segment.start),
      end: scale(segment.end),
      words: segment.words.map((word) => ({
        ...word,
        start: scale(word.start),
        end: scale(word.end),
      })),
    })),
  };
};

/**
 * 变速（上游 shift_tempo 语义）：生成 tempo 变体音频 + 缩放后的 transcript。
 */
export const shiftTempo = async (song: IShiftSong, tempo: number, cache: string): Promise<IKtvShiftResult> => {
  const key = song.overrideKey ?? song.key;
  if (!key) {
    throw new Error('No key available (analyze the song first)');
  }

  const targetTempo = normalizeTempo(tempo);
  const isDefaultCombo = isBaseOriginalSelection(song, key, targetTempo);

  const targetInst = variantInstrumentalPath(cache, song.hash, key, targetTempo);
  const targetVoc = variantVocalsPath(cache, song.hash, key, targetTempo);

  // 目标变体已存在（或默认组合的 legacy 存在）→ 仅更新 DB 状态
  const targetExists = (await pathExist(targetInst)) && (await pathExist(targetVoc));
  if (targetExists || isDefaultCombo) {
    return { vocals_path: targetVoc, instrumental_path: targetInst, cached: targetExists || isDefaultCombo };
  }

  const tempoRatio = targetTempo / 1.0;
  const source = await resolveCanonicalStemsForKey(cache, song, key);
  await runRubberbandPair(source.instrumental, targetInst, source.vocals, targetVoc, 1.0, tempoRatio);

  // 缩放 transcript
  const sourceTranscriptPath = transcriptPath(cache, song.hash);
  if (await pathExist(sourceTranscriptPath)) {
    try {
      const raw = await readFile(sourceTranscriptPath);
      const sourceTranscript = JSON.parse(raw ?? '{}') as IKtvTranscript;
      const scaleFactor = 1.0 / targetTempo;
      const scaled = scaleTranscriptTimestamps(sourceTranscript, scaleFactor);
      scaled.tempo = targetTempo;
      scaled.key = key;
      await saveFile(variantTranscriptPath(cache, song.hash, targetTempo), JSON.stringify(scaled, null, 2));
    } catch (error) {
      logger.warn(`[ktv] Failed to scale transcript for ${song.hash}: ${(error as Error).message}`);
    }
  }

  return { vocals_path: targetVoc, instrumental_path: targetInst, cached: false };
};

/**
 * 变调（上游 shift_key 语义）：生成 key 变体（pitch ratio），tempo 沿用当前值。
 * 说明：上游 shift_key 先处理 canonical（key,1.0）再叠加 tempo 变换；
 * 简化实现直接以 canonical stems 为源、按 pitch/tempo 组合生成目标变体。
 */
export const shiftKey = async (
  song: IShiftSong,
  targetKey: string,
  keyOffset: number,
  cache: string,
): Promise<IKtvShiftResult> => {
  const targetTempo = normalizeTempo(song.tempo);

  if (song.noStems) {
    throw new Error('Key shift is not supported for songs without stems (no_stems)');
  }

  const isDefault = isBaseOriginalSelection(song, targetKey, targetTempo);
  const targetInst = variantInstrumentalPath(cache, song.hash, targetKey, targetTempo);
  const targetVoc = variantVocalsPath(cache, song.hash, targetKey, targetTempo);

  if ((await pathExist(targetInst)) && (await pathExist(targetVoc))) {
    return { vocals_path: targetVoc, instrumental_path: targetInst, cached: true };
  }

  if (isDefault) {
    const source = await resolveCanonicalStemsForKey(cache, song, targetKey);
    return {
      vocals_path: source.vocals,
      instrumental_path: source.instrumental,
      cached: true,
    };
  }

  // pitch ratio：由 key_offset 推导（2^(offset/12)）
  const pitchRatio = 2 ** (keyOffset / 12);
  const sourceKey = song.overrideKey ?? song.key;
  if (!sourceKey) {
    throw new Error('No source key available');
  }
  const source = await resolveCanonicalStemsForKey(cache, song, sourceKey);
  await runRubberbandPair(source.instrumental, targetInst, source.vocals, targetVoc, pitchRatio, targetTempo);

  return { vocals_path: targetVoc, instrumental_path: targetInst, cached: false };
};

/**
 * 播放音频路径解析（上游 get_audio_paths 语义）。
 */
export const getAudioPaths = async (song: IShiftSong, cache: string): Promise<IKtvAudioPaths> => {
  const original = song.noStems ? '' : instrumentalPath(cache, song.hash);
  const transcript = transcriptPath(cache, song.hash);

  if (song.noStems) {
    return { original: song.path, vocals: null, instrumental: null, transcript };
  }

  const key = song.overrideKey ?? song.key;
  const tempo = normalizeTempo(song.tempo);

  if (key) {
    const variantInst = variantInstrumentalPath(cache, song.hash, key, tempo);
    const variantVoc = variantVocalsPath(cache, song.hash, key, tempo);
    if ((await pathExist(variantInst)) && (await pathExist(variantVoc))) {
      return { original, vocals: variantVoc, instrumental: variantInst, transcript };
    }
  }

  const legacyInst = instrumentalPath(cache, song.hash);
  const legacyVoc = vocalsPath(cache, song.hash);
  return { original, vocals: legacyVoc, instrumental: legacyInst, transcript };
};
