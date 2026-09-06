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

import { readdir } from 'node:fs/promises';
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

/** 半音阶音名（sharp 优先，与 Python 调性检测产物命名一致，如 G#m） */
const SEMITONE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SEMITONE_OF: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

/**
 * 转调：把调名（如 "Bm" / "C" / "G#m"）按半音偏移换算为目标调名（保留 m 后缀）。
 * 输出统一用升号（#）记号，与 Python 调性检测/产物命名保持一致。
 */
export const transposeKeyName = (key: string, offset: number): string => {
  const match = /^([A-Ga-g])([#b]?)(m?)$/.exec(key.trim());
  if (!match) return key;
  const [, root, acc, minor] = match;
  const base = SEMITONE_OF[`${root.toUpperCase()}${acc}`];
  if (base === undefined) return key;
  const target = (base + ((offset % 12) + 12)) % 12;
  return `${SEMITONE_NAMES[target]}${minor}`;
};

/** 变体（key+tempo）音频路径 */
const variantInstrumentalPath = (cache: string, hash: string, key: string, tempo: number) =>
  join(cache, `${hash}_instrumental_${sanitizeKey(key)}_${formatTempo(tempo)}.mp3`);
const variantVocalsPath = (cache: string, hash: string, key: string, tempo: number) =>
  join(cache, `${hash}_vocals_${sanitizeKey(key)}_${formatTempo(tempo)}.mp3`);

/** 变体 transcript 路径 */
const variantTranscriptPath = (cache: string, hash: string, tempo: number) =>
  join(cache, `${hash}_transcript_${formatTempo(tempo)}.json`);

/** 变体 transcript 路径（导出，供路由/前端拼下载 URL 用） */
export const ktvVariantTranscriptPath = variantTranscriptPath;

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
 * ffmpeg 优先用 BinaryService 安装的 ~/.zy/bin/ffmpeg；缺失时回退 PATH 中的系统
 * ffmpeg（如 /usr/bin/ffmpeg），否则变调/变速 500。
 */
export const runRubberband = async (
  input: string,
  output: string,
  pitchRatio: number,
  tempoRatio: number,
): Promise<void> => {
  const bundledFfmpeg = join(HOME_BIN_PATH, getBinaryName('ffmpeg'));
  const ffmpeg = (await pathExist(bundledFfmpeg)) ? bundledFfmpeg : getBinaryName('ffmpeg');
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
 * 从缓存产物文件名反推 canonical key（{hash}_vocals_{key}_1.0.mp3）。
 * 用于 DB key 缺失但分离产物已存在的情形（如无人声/纯音乐样本调性检测失败），
 * 避免 shift 请求被 400 硬拒 —— 已有产物即可正常播放/变调。
 *
 * 注意：分析产物与变调产物命名规则相同（{hash}_vocals_{key}_{tempo}.mp3），
 * 多次变调后目录会同时存在多个 key 的变体（如 G#m_1.0、A#m_1.0、F#m_1.0）。
 * 不能按 readdir 顺序取第一个（顺序不稳定 → 基线 key 随机漂移、变调叠加错误），
 * 必须取 **mtime 最早**的候选 —— 原始分析产物最先生成，变调产物时间更晚。
 */
export const detectArtifactKey = async (cache: string, hash: string): Promise<string | null> => {
  try {
    const { stat } = await import('node:fs/promises');
    const entries = await readdir(cache);
    const prefix = `${hash}_vocals_`;
    const suffix = '_1.0.mp3';
    const candidates: Array<{ key: string; mtime: number }> = [];
    for (const name of entries) {
      if (!name.startsWith(prefix) || !name.endsWith(suffix)) continue;
      const key = name.slice(prefix.length, -suffix.length);
      if (!key || key === 'Unknown') continue;
      try {
        const st = await stat(`${cache}/${name}`);
        candidates.push({ key, mtime: st.mtimeMs });
      } catch {
        /* stat 失败的文件跳过 */
      }
    }
    if (!candidates.length) return null;
    // mtime 最早的候选 = 原始分析产物（变调产物时间更晚），基线稳定
    candidates.sort((a, b) => a.mtime - b.mtime);
    return candidates[0].key;
  } catch {
    return null;
  }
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
 * 变速（上游 shift_tempo 语义，简化版）：仅处理 tempo 变化（canonical key）。
 * 变调由 shiftKey 单独处理。
 */
export const shiftTempo = async (
  song: IShiftSong,
  canonicalKey: string,
  tempo: number,
  cache: string,
): Promise<IKtvShiftResult> => {
  const targetTempo = normalizeTempo(tempo);

  const targetInst = variantInstrumentalPath(cache, song.hash, canonicalKey, targetTempo);
  const targetVoc = variantVocalsPath(cache, song.hash, canonicalKey, targetTempo);

  // 目标变体已存在 → 直接返回
  if ((await pathExist(targetInst)) && (await pathExist(targetVoc))) {
    return { vocals_path: targetVoc, instrumental_path: targetInst, cached: true };
  }

  // tempo=1.0 → canonical stems（cached）
  if (targetTempo === 1.0) {
    const source = await resolveCanonicalStemsForKey(cache, song, canonicalKey);
    return {
      vocals_path: source.vocals,
      instrumental_path: source.instrumental,
      cached: true,
    };
  }

  // 以 canonical stems 为源，按 tempo ratio 生成目标变体
  const source = await resolveCanonicalStemsForKey(cache, song, canonicalKey);
  await runRubberbandPair(source.instrumental, targetInst, source.vocals, targetVoc, 1.0, targetTempo);

  // 缩放 transcript 时间戳
  const baseTranscriptPath = transcriptPath(cache, song.hash);
  if (await pathExist(baseTranscriptPath)) {
    try {
      const raw = await readFile(baseTranscriptPath);
      const baseTranscript = JSON.parse(raw ?? '{}') as IKtvTranscript;
      const scaleFactor = 1.0 / targetTempo;
      const scaled = scaleTranscriptTimestamps(baseTranscript, scaleFactor);
      scaled.tempo = targetTempo;
      scaled.key = canonicalKey;
      await saveFile(variantTranscriptPath(cache, song.hash, targetTempo), JSON.stringify(scaled, null, 2));
    } catch (error) {
      logger.warn(`[ktv] Failed to scale transcript for ${song.hash}: ${(error as Error).message}`);
    }
  }

  return { vocals_path: targetVoc, instrumental_path: targetInst, cached: false };
};

/**
 * 变调（上游 shift_key 语义，简化版）：仅处理 key 变化（tempo=1.0 的 canonical stems）。
 * 变速由 shiftTempo 单独处理。
 */
export const shiftKey = async (
  song: IShiftSong,
  canonicalKey: string,
  targetKey: string,
  cache: string,
): Promise<IKtvShiftResult> => {
  if (song.noStems) {
    throw new Error('Key shift is not supported for songs without stems (no_stems)');
  }

  const targetInst = variantInstrumentalPath(cache, song.hash, targetKey, 1.0);
  const targetVoc = variantVocalsPath(cache, song.hash, targetKey, 1.0);

  // 目标变体已存在 → 直接返回
  if ((await pathExist(targetInst)) && (await pathExist(targetVoc))) {
    return { vocals_path: targetVoc, instrumental_path: targetInst, cached: true };
  }

  // 目标 key 等于 canonical key → 使用 canonical stems（cached）
  if (targetKey === canonicalKey) {
    const source = await resolveCanonicalStemsForKey(cache, song, canonicalKey);
    return {
      vocals_path: source.vocals,
      instrumental_path: source.instrumental,
      cached: true,
    };
  }

  // 以 canonical stems 为源，按 pitch ratio 生成目标 key 变体
  const pitchRatio = 2 ** (song.keyOffset / 12);
  const source = await resolveCanonicalStemsForKey(cache, song, canonicalKey);
  await runRubberbandPair(source.instrumental, targetInst, source.vocals, targetVoc, pitchRatio, 1.0);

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
