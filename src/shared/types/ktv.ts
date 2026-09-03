/**
 * KTV 共享类型 —— 移植自 Nightingale（上游 song.rs / lyrics.rs / library_model.rs 的 ts-rs 导出形状）
 *
 * 字段名保持与上游 transcript.json / LRCLIB API 一致（snake_case），
 * 因为 main 进程直接读写 Python 分析管线产出的 JSON 文件与 LRCLIB 响应。
 */

/** 本地媒体库中的一首歌（对应上游 Song，字段按 zytv DbService 落库裁剪） */
export interface IKtvSong {
  /** blake3 文件哈希 hex(16)，与上游一致，保证分析缓存可复用 */
  id: string;
  /** 文件绝对路径 */
  path: string;
  title: string;
  artist: string;
  album: string;
  /** 时长（秒） */
  duration_secs: number;
  size: number;
  mtime: number;
  /** 是否已完成分析（含"纯歌词对齐"） */
  is_analyzed: boolean;
  /** 识别语言（null 表示未知，不做强制对齐覆盖） */
  language: string | null;
  /** transcript 来源：whisperx | lrc | usdx | parakeet … */
  transcript_source: string | null;
  /** 基础调性，如 "C"、"F#m"（未变速前的原始调性） */
  key: string | null;
  /** 用户手动指定的调性覆盖 */
  override_key: string | null;
  /** 速度倍率（1.0 = 原速） */
  tempo: number;
  /** 半音偏移（正=升调，负=降调） */
  key_offset: number;
  /** 是否无伴奏分离（true = 直接唱原曲 mix） */
  no_stems: boolean;
  /** 最近一次分析失败原因 */
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

/** transcript.json 中的一个词级时间戳（上游 LrcWord / Python word dict） */
export interface IKtvTranscriptWord {
  word: string;
  start: number;
  end: number;
  /** CJK/韩文等语言附加的罗马音/拼音注音（Python attach_reading 产出，可缺省） */
  reading?: string | null;
  /** 参考音高（f0 的中音 midi 值，如 69=C4；Python pitch.py 产出，可缺省） */
  pitch?: number | null;
}

/** transcript.json 中的一个展示段（上游 LrcSegment / Python segment dict） */
export interface IKtvTranscriptSegment {
  text: string;
  start: number;
  end: number;
  words: IKtvTranscriptWord[];
}

/** Python 分析管线产出的 transcript.json 结构 */
export interface IKtvTranscript {
  /** 识别语言（null = 未知） */
  language: string | null;
  /** 来源标记：lrc | whisperx | parakeet | usdx … */
  source: string;
  /** 基础调性 */
  key: string | null;
  /** 速度倍率 */
  tempo: number;
  /** 是否无伴奏分离 */
  no_stems: boolean;
  segments: IKtvTranscriptSegment[];
}

/** LRCLIB 搜索结果候选（上游 LrclibCandidate） */
export interface IKtvLrclibCandidate {
  track_name: string;
  artist_name: string;
  album_name: string;
  /** 歌曲时长（秒） */
  duration_secs: number;
  /** 纯歌词行（前端展示用，由 plain_lyrics 构建） */
  lines: string[];
  /** 带行级时间戳的 LRC（可为 null） */
  synced_lyrics: string | null;
  /** LRCLIB 原始纯歌词（对应其 plainLyrics 字段） */
  plain_lyrics: string;
}

/** 分析队列中的一项状态 */
export interface IKtvAnalysisItem {
  /** 歌曲哈希 */
  hash: string;
  /** 当前进度 0-100 */
  pct: number;
  /** 进度描述 */
  msg: string;
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  error: string | null;
}

/** 分析队列快照（Fastify GET /v1/ktv/analysis 返回） */
export interface IKtvAnalysisStatus {
  running: boolean;
  /** 是否有待办任务 */
  pending: boolean;
  items: IKtvAnalysisItem[];
  /** 当前设备（cuda | cpu | mps …，来自 Python 握手） */
  device: string | null;
}

/** 变调/变速产物（上游 ShiftResult） */
export interface IKtvShiftResult {
  /** 生成的人声路径（可能为 null，无 stems 时仅原 mix） */
  vocals_path: string | null;
  /** 生成的伴奏路径（可能为 null） */
  instrumental_path: string | null;
  /** 是否命中缓存（无需重新生成） */
  cached: boolean;
}

/** 播放所需的音频路径集合（上游 AudioPaths） */
export interface IKtvAudioPaths {
  /** 原曲 mix */
  original: string;
  /** 人声 stems（可能为 null） */
  vocals: string | null;
  /** 伴奏 stems（可能为 null） */
  instrumental: string | null;
  /** 实际使用的 transcript 路径 */
  transcript: string;
}
