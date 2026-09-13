/**
 * SongScanner —— 移植自 Nightingale `app-core/src/scanner.rs` + `source/folder.rs`。
 *
 * 递归扫描本地目录中的音频/视频文件，用 blake3 计算文件哈希（与上游一致），
 * 并通过 ffprobe 提取标题/艺术家/专辑/时长等元数据。
 */

import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';

import { loggerService } from '@logger';
import { ffmpegService } from '@main/services/FFmpegService';
import { pathExist } from '@main/utils/file';
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { LOG_MODULE } from '@shared/config/logger';
import { isArrayEmpty } from '@shared/modules/validate';

const logger = loggerService.withContext(LOG_MODULE.KTV);

/** 支持的音频扩展名（与上游 README 一致） */
export const AUDIO_EXTENSIONS = ['.mp3', '.flac', '.ogg', '.opus', '.wav', '.m4a', '.aac', '.wma'] as const;

/** 支持的视频扩展名（与上游 README 一致） */
export const VIDEO_EXTENSIONS = ['.mp4', '.mkv', '.avi', '.webm', '.mov', '.m4v'] as const;

/** 默认排除的隐藏目录/系统目录 */
const SKIP_DIRS = new Set(['.git', 'node_modules', '.Trash', '$RECYCLE.BIN', 'System Volume Information']);

/** 单文件哈希分块大小（与上游 8192 一致） */
const HASH_CHUNK_SIZE = 8192;

export interface IScannedSong {
  id: string;
  path: string;
  title: string;
  artist: string;
  album: string;
  durationSecs: number;
  size: number;
  mtime: number;
  /** 容器内是否有视频轨（KTV 视频源判定：有画面、可切伴音/原声、内嵌字幕） */
  hasVideo: boolean;
  /** 音频轨数量（≥2 = 伴音/原声可切换） */
  audioTrackCount: number;
  /** 字幕轨数量（内嵌歌词字幕） */
  subtitleTrackCount: number;
}

export interface IScanResult {
  songs: IScannedSong[];
  /** 实际扫描的文件总数（含被排除的） */
  total: number;
  errors: string[];
}

export interface IScanOptions {
  /** 是否强制重新读取元数据（默认 false：已存在记录保留原元数据，由上层 upsert 处理） */
  force?: boolean;
  /** 扫描时的进度回调（已处理文件数） */
  onProgress?: (processed: number, total: number) => void;
}

/**
 * 计算文件的 blake3 哈希（hex 前 32 字符 = 16 字节），与上游 `compute_file_hash`
 * 一致（上游 `hasher.finalize().to_hex()[..32]`，截取前 16 字节的 hex）。
 */
export async function computeFileHash(path: string): Promise<string> {
  const hasher = blake3.create();
  const stream = createReadStream(path, { highWaterMark: HASH_CHUNK_SIZE });

  for await (const chunk of stream) {
    hasher.update(chunk as Uint8Array);
  }

  return bytesToHex(hasher.digest()).slice(0, 32);
}

const isSupportedFile = (filePath: string): boolean => {
  const ext = extname(filePath).toLowerCase();
  return (AUDIO_EXTENSIONS as readonly string[]).includes(ext) || (VIDEO_EXTENSIONS as readonly string[]).includes(ext);
};

/** 从文件路径推导标题（去掉扩展名），与上游 folder source 行为一致 */
const titleFromPath = (filePath: string): string => {
  const base = filePath.split(/[\\/]/).pop() ?? filePath;
  return base.replace(/\.[^.]+$/, '');
};

/**
 * 无 ID3 标签时的文件名回退拆歌手：本地下载站文件多为
 * `歌名_歌手` / `歌名 - 歌手` 命名（如 `痴心绝对_李圣杰`），
 * 与 LyricsService.splitTitleArtist 语义一致；后半段若命中常见
 * KTV 标记后缀（伴奏/原声带等）则不当作歌手，避免误拆。
 */
const SONG_TAG_SUFFIXES = new Set([
  '伴奏',
  '原声',
  '原声带',
  '纯音乐',
  '演唱会',
  'live',
  'LIVE',
  'karaoke',
  'KTV',
  'mv',
  'MV',
]);

const splitArtistFromName = (fallbackTitle: string): { title: string; artist: string } => {
  const sepIdx = Math.max(fallbackTitle.lastIndexOf('_'), fallbackTitle.lastIndexOf(' - '));
  if (sepIdx <= 0 || sepIdx >= fallbackTitle.length - 1) {
    return { title: fallbackTitle, artist: '' };
  }
  const left = fallbackTitle.slice(0, sepIdx).trim();
  const right = fallbackTitle.slice(sepIdx + (fallbackTitle[sepIdx] === '_' ? 1 : 3)).trim();
  if (!left || !right || SONG_TAG_SUFFIXES.has(right)) {
    return { title: fallbackTitle, artist: '' };
  }
  return { title: left, artist: right };
};

const extractMetadata = async (
  filePath: string,
  fallbackTitle: string,
): Promise<
  Pick<
    IScannedSong,
    'title' | 'artist' | 'album' | 'durationSecs' | 'hasVideo' | 'audioTrackCount' | 'subtitleTrackCount'
  >
> => {
  // ffprobe 元数据：format.tags 优先，缺失时回退到文件名。
  // 注意：ffmpeg 二进制是懒初始化的（prepare 仅 /system/ffmpeg 路由触发），
  // 直接扫描时 getInfo 会因未初始化返回 null → 所有歌曲三列落默认值。
  // 这里首次失败时先 ensure prepare 再重试一次，保证扫描即能读到真实元数据。
  const probeOnce = async (): Promise<ReturnType<typeof ffmpegService.getInfo>> => {
    try {
      return await ffmpegService.getInfo(filePath);
    } catch {
      return null;
    }
  };

  let probe = await probeOnce();
  if (!probe && typeof ffmpegService.prepare === 'function') {
    try {
      await ffmpegService.prepare();
    } catch {
      /* 二进制缺失等：保持 null，走文件名回退 */
    }
    probe = await probeOnce();
  }

  const tags = probe?.format?.tags ?? {};
  const duration = Number(probe?.format?.duration ?? 0);

  // 流信息（KTV 视频源判定）：容器内视频轨/音频轨/字幕轨计数。
  // 有视频轨 → 视频源（画面 + 多音轨伴音/原声 + 内嵌字幕，走 mpv）；
  // 无视频轨 → 纯音频（stems 分离/变调变速/浏览器 audio 流程不变）。
  const streams = probe?.streams ?? [];
  const hasVideo = streams.some((s) => s.codec_type === 'video');
  const audioTrackCount = streams.filter((s) => s.codec_type === 'audio').length;
  const subtitleTrackCount = streams.filter((s) => s.codec_type === 'subtitle').length;

  let title = String(tags.title || fallbackTitle);
  let artist = String(tags.artist || '');
  const album = String(tags.album || '');

  // 无标签文件（artist 缺失）→ 尝试从 `歌名_歌手` / `歌名 - 歌手` 文件名拆出歌手
  if (!artist || artist === 'Unknown Artist') {
    const parsed = splitArtistFromName(fallbackTitle);
    if (parsed.artist) {
      title = parsed.title;
      artist = parsed.artist;
    } else {
      artist = artist || 'Unknown Artist';
    }
  }

  return {
    title,
    artist,
    album,
    durationSecs: Number.isFinite(duration) ? duration : 0,
    hasVideo,
    audioTrackCount,
    subtitleTrackCount,
  };
};

/**
 * 递归扫描目录。忽略隐藏目录与系统目录。
 */
export async function scanDirectory(dir: string, options: IScanOptions = {}): Promise<IScanResult> {
  const songs: IScannedSong[] = [];
  const errors: string[] = [];
  let total = 0;

  const walk = async (current: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch (error) {
      errors.push(`${current}: ${(error as Error).message}`);
      return;
    }

    for (const entry of entries) {
      const fullPath = join(current, entry.name);

      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
        await walk(fullPath);
        continue;
      }

      if (!entry.isFile() || !isSupportedFile(fullPath)) continue;
      total += 1;
      options.onProgress?.(songs.length, total);

      try {
        const info = await stat(fullPath);
        const id = await computeFileHash(fullPath);
        const fallbackTitle = titleFromPath(fullPath);
        const meta = await extractMetadata(fullPath, fallbackTitle);

        songs.push({
          id,
          path: fullPath,
          title: meta.title,
          artist: meta.artist,
          album: meta.album,
          durationSecs: meta.durationSecs,
          size: info.size,
          mtime: Math.floor(info.mtimeMs),
          hasVideo: meta.hasVideo,
          audioTrackCount: meta.audioTrackCount,
          subtitleTrackCount: meta.subtitleTrackCount,
        });
      } catch (error) {
        errors.push(`${fullPath}: ${(error as Error).message}`);
      }
    }
  };

  if (!(await pathExist(dir))) {
    return { songs, total, errors: [`Directory not found: ${dir}`] };
  }

  await walk(dir);
  logger.debug(`[ktv] Scanned ${dir}: ${songs.length} songs (${errors.length} errors)`);

  return { songs, total, errors: isArrayEmpty(errors) ? [] : errors };
}
