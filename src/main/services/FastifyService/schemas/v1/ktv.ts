import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

import { PageQuery, ResponseErrorSchema, ResponseSuccessSchema } from '../base';

const API_PREFIX = 'ktv';

const KtvSongSchema = Type.Object({
  id: Type.String({ description: 'blake3 file hash hex' }),
  path: Type.String({ description: 'absolute file path' }),
  title: Type.String({ description: 'song title' }),
  artist: Type.String({ description: 'artist' }),
  album: Type.String({ description: 'album' }),
  durationSecs: Type.Optional(Type.Number({ description: 'duration in seconds' })),
  size: Type.Optional(Type.Integer({ format: 'int64', description: 'file size bytes' })),
  mtime: Type.Optional(Type.Integer({ format: 'int64', description: 'file mtime ms' })),
  isAnalyzed: Type.Optional(Type.Boolean({ description: 'analysis completed flag' })),
  language: Type.Optional(Type.String({ description: 'detected language, nullable' })),
  transcriptSource: Type.Optional(Type.String({ description: 'transcript source' })),
  key: Type.Optional(Type.String({ description: 'detected key' })),
  overrideKey: Type.Optional(Type.String({ description: 'user key override' })),
  tempo: Type.Optional(Type.Number({ description: 'tempo multiplier' })),
  keyOffset: Type.Optional(Type.Integer({ format: 'int32', description: 'semitone offset' })),
  noStems: Type.Optional(Type.Boolean({ description: 'no stem separation flag' })),
  error: Type.Optional(Type.String({ description: 'last analysis error, nullable' })),
  createdAt: Type.Optional(Type.Integer({ format: 'int64', description: 'created timestamp' })),
  updatedAt: Type.Optional(Type.Integer({ format: 'int64', description: 'updated timestamp' })),
});

const KtvSongListResponse = Type.Object({
  list: Type.Array(KtvSongSchema),
  total: Type.Number({ description: 'Total count' }),
});

const KtvSongListResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: KtvSongListResponse,
  },
  { description: 'Response schema for KTV song list' },
);

const AnalysisItemSchema = Type.Object({
  hash: Type.String({ description: 'song hash' }),
  pct: Type.Number({ description: 'progress 0-100' }),
  msg: Type.String({ description: 'progress message' }),
  status: Type.String({
    enum: ['queued', 'running', 'done', 'error', 'cancelled'],
    description: 'queue status',
  }),
  error: Type.Optional(Type.String({ description: 'error message, nullable' })),
});

const AnalysisStatusResponse = Type.Object({
  running: Type.Boolean({ description: 'whether a job is running' }),
  pending: Type.Boolean({ description: 'whether jobs are pending' }),
  device: Type.Optional(Type.String({ description: 'analyzer device (cuda/cpu/mps)' })),
  items: Type.Array(AnalysisItemSchema),
});

const AnalysisStatusResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: AnalysisStatusResponse,
  },
  { description: 'Response schema for analysis status' },
);

const CheckItemSchema = Type.Object({
  key: Type.String({ description: 'check key: venv | ffmpeg | separator | whisper' }),
  ok: Type.Boolean({ description: 'whether the check passed' }),
  hintKey: Type.String({ description: 'i18n hint key when failed' }),
  fixable: Type.Boolean({
    description: 'gap can be auto-fixed by one-click init (download models / build venv)',
  }),
});

const ReadinessResponse = Type.Object({
  ready: Type.Boolean({ description: 'all checks passed' }),
  modelsReady: Type.Boolean({ description: 'separator model initialized to userData' }),
  checks: Type.Array(CheckItemSchema),
});

const ReadinessResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: ReadinessResponse,
  },
  { description: 'Response schema for KTV environment readiness' },
);

export const scanSchema = {
  tags: [API_PREFIX],
  summary: 'Scan KTV music directory',
  description: 'Recursively scan a local directory for audio/video files and upsert them into the KTV library',
  body: Type.Object({
    dir: Type.String({ description: 'directory to scan' }),
    force: Type.Optional(Type.Boolean({ description: 'force re-read metadata (default false)' })),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          total: Type.Integer({ format: 'int32', description: 'total found files' }),
          added: Type.Integer({ format: 'int32', description: 'songs added/updated' }),
          errors: Type.Array(Type.String({ description: 'scan error messages' })),
        }),
      },
      { description: 'Response schema for scan' },
    ),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const pageSchema = {
  tags: [API_PREFIX],
  summary: 'Get KTV song page',
  description: 'Get KTV library list with pagination, keyword and analyzed filtering',
  querystring: Type.Partial(
    Type.Object({
      kw: Type.String({ description: 'search keyword (title/artist)' }),
      analyzed: Type.Optional(Type.Boolean({ description: 'filter by analyzed state' })),
      ...PageQuery,
    }),
  ),
  response: {
    200: KtvSongListResponseSchema,
    500: ResponseErrorSchema,
  },
};

export const analyzeSchema = {
  tags: [API_PREFIX],
  summary: 'Enqueue songs for analysis',
  description:
    'Queue one or more songs (by hash) for stem separation + lyrics transcription. Empty or "all" analyzes all pending songs',
  body: Type.Object({
    hashes: Type.Optional(
      Type.Array(Type.String({ description: 'song hash list' }), { description: 'hashes to analyze' }),
    ),
    all: Type.Optional(Type.Boolean({ description: 'analyze all pending songs' })),
    separator: Type.Optional(Type.String({ enum: ['karaoke', 'demucs'], description: 'stem separator' })),
    engine: Type.Optional(Type.String({ enum: ['whisper', 'parakeet'], description: 'ASR engine' })),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          enqueued: Type.Integer({ format: 'int32', description: 'number of newly queued songs' }),
        }),
      },
      { description: 'Response schema for analyze' },
    ),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const cancelSchema = {
  tags: [API_PREFIX],
  summary: 'Cancel analysis',
  description: 'Cancel queued or running analyses for the given hashes (or all)',
  body: Type.Object({
    hashes: Type.Optional(Type.Array(Type.String({ description: 'song hash list' }))),
    all: Type.Optional(Type.Boolean({ description: 'cancel all' })),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          cancelled: Type.Integer({ format: 'int32', description: 'number of cancelled jobs' }),
        }),
      },
      { description: 'Response schema for cancel' },
    ),
    500: ResponseErrorSchema,
  },
};

export const statusSchema = {
  tags: [API_PREFIX],
  summary: 'Get analysis status',
  description: 'Get the current analysis queue snapshot with per-song progress',
  response: {
    200: AnalysisStatusResponseSchema,
    500: ResponseErrorSchema,
  },
};

export const songSchema = {
  tags: [API_PREFIX],
  summary: 'Get single KTV song',
  description: 'Get one KTV library record by hash',
  params: Type.Object({
    hash: Type.String({ description: 'song hash' }),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: KtvSongSchema,
      },
      { description: 'Response schema for single KTV song' },
    ),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const readinessSchema = {
  tags: [API_PREFIX],
  summary: 'Get KTV environment readiness',
  description:
    'Check whether the Python venv, ffmpeg, separator model and whisper cache are ready for analysis (first-run guidance)',
  response: {
    200: ReadinessResponseSchema,
    500: ResponseErrorSchema,
  },
};

const ShiftResponse = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: Type.Object(
      {
        hash: Type.String({ description: 'song hash' }),
        key: Type.String({ description: 'effective key (after offset)' }),
        tempo: Type.Number({ description: 'effective tempo' }),
        cached: Type.Boolean({ description: 'whether variant files were already cached' }),
        original: Type.String({ description: 'original mix absolute path (no_stems 时兜底)' }),
        vocals: Type.String({ description: 'vocals stem absolute path' }),
        instrumental: Type.String({ description: 'instrumental stem absolute path' }),
        transcript: Type.String({ description: 'transcript json path (tempo-scaled when tempo != 1)' }),
      },
      { description: 'Playable audio/transcript paths for the requested key/tempo' },
    ),
  },
  { description: 'Response schema for shift request' },
);

const LrclibCandidateSchema = Type.Object({
  track_name: Type.String(),
  artist_name: Type.String(),
  album_name: Type.String(),
  duration_secs: Type.Integer({ format: 'int32' }),
  plain_lyrics: Type.String(),
  synced_lyrics: Type.Union([Type.String(), Type.Null()], { description: 'LRC with timestamps or null' }),
  lines: Type.Array(Type.String(), { description: 'plain lyric lines (derived)' }),
});

export const lyricsGetSchema = {
  tags: [API_PREFIX],
  summary: 'Get saved lyrics lines',
  description:
    'Read the saved lyrics json ({hash}.lyrics.json) — plain lines (align mode) plus optional synced LRC text (playback highlight)',
  params: Type.Object({
    hash: Type.String({ description: 'song hash' }),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          lines: Type.Array(Type.String({ description: 'lyric line text; empty if none saved' })),
          synced: Type.Union([Type.String({ description: 'LRC text with [mm:ss] timestamps' }), Type.Null()]),
        }),
      },
      { description: 'Saved lyric lines' },
    ),
    500: ResponseErrorSchema,
  },
};

export const lyricsSaveSchema = {
  tags: [API_PREFIX],
  summary: 'Save lyric lines',
  description:
    'Persist lyrics to {hash}.lyrics.json — lines (plain, used by analyze in align mode and the editor) plus optional synced LRC for playback highlight',
  body: Type.Object({
    hash: Type.String({ description: 'song hash' }),
    lines: Type.Array(Type.String({ description: 'lyric line text' })),
    synced: Type.Optional(Type.Union([Type.String({ description: 'LRC text with [mm:ss] timestamps' }), Type.Null()])),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({ saved: Type.Integer({ description: 'line count persisted' }) }),
      },
      { description: 'Save result' },
    ),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const lyricsSearchSchema = {
  tags: [API_PREFIX],
  summary: 'Search LRCLIB candidates',
  description: 'Query LRCLIB for lyric candidates matching the song title/artist (from DB by hash)',
  body: Type.Object({
    hash: Type.String({ description: 'song hash to look up title/artist/duration' }),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          list: Type.Array(LrclibCandidateSchema, { description: 'LRCLIB candidates, best-first' }),
        }),
      },
      { description: 'LRCLIB search result' },
    ),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const shiftSchema = {
  tags: [API_PREFIX],
  summary: 'Resolve/generate key-shift and tempo-shift playback paths',
  description:
    'Given a song hash, key offset (semitones) and tempo, ensure the matching stem variants exist ' +
    '(running ffmpeg rubberband when missing) and return playable absolute paths plus the tempo-scaled transcript.',
  body: Type.Object({
    hash: Type.String({ description: 'song hash' }),
    keyOffset: Type.Optional(Type.Integer({ minimum: -12, maximum: 12, description: 'semitone offset (default 0)' })),
    tempo: Type.Optional(Type.Number({ minimum: 0.5, maximum: 2, description: 'tempo multiplier (default 1)' })),
  }),
  response: {
    200: ShiftResponse,
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

/** KTV 环境初始化状态（POST /env/init 与 GET /env/status 共用 data 结构） */
const EnvInitStatusData = Type.Object({
  running: Type.Boolean({ description: 'whether the init task is running' }),
  stage: Type.String({
    enum: ['idle', 'env', 'models', 'done', 'error'],
    description: 'current init stage: env (venv build) | models (model download) | done | error',
  }),
  pct: Type.Number({ description: 'overall progress 0-100' }),
  msg: Type.String({ description: 'stage message' }),
  error: Type.Optional(Type.String({ description: 'last failure reason, nullable' })),
});

const EnvInitStatusResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: EnvInitStatusData,
  },
  { description: 'Response schema for KTV env init status' },
);

export const envInitSchema = {
  tags: [API_PREFIX],
  summary: 'Start one-click KTV environment init (venv build + model download)',
  description:
    'Kick off the async KTV analyzer environment setup: uv binary → copy ktvPyBase sources to userData → ' +
    'uv sync (creates .venv) → download separator model (~900MB). Poll GET /v1/ktv/env/status for progress.',
  response: {
    200: EnvInitStatusResponseSchema,
    500: ResponseErrorSchema,
  },
};

export const envInitStatusSchema = {
  tags: [API_PREFIX],
  summary: 'Get KTV environment init progress',
  description: 'Return the current one-click init task status (stage/pct/error), for frontend polling.',
  response: {
    200: EnvInitStatusResponseSchema,
    500: ResponseErrorSchema,
  },
};

const KtvConfigData = Type.Object({
  /** 当前生效的产物/歌词保存目录（绝对路径） */
  dir: Type.String({ description: 'current artifacts/lyrics save directory (absolute)' }),
  /** 默认目录 userData/ktv/songs */
  defaultDir: Type.String({ description: 'default directory userData/ktv/songs' }),
  /** 用户自定义目录（空字符串 = 未自定义，使用默认） */
  customDir: Type.String({ description: 'user custom directory, empty when using default' }),
});

const KtvConfigResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: KtvConfigData,
  },
  { description: 'Response schema for KTV save-directory config' },
);

export const ktvConfigSchema = {
  tags: [API_PREFIX],
  summary: 'Get KTV artifacts/lyrics save directory config',
  description:
    'Return the currently effective analysis-artifacts/lyrics save directory (custom or default userData/ktv/songs).',
  response: {
    200: KtvConfigResponseSchema,
    500: ResponseErrorSchema,
  },
};

export const ktvConfigSaveSchema = {
  tags: [API_PREFIX],
  summary: 'Set KTV artifacts/lyrics save directory',
  description:
    'Set a custom save directory for analysis artifacts (stem variants/transcript) and lyrics files. ' +
    'Pass empty string to restore the default (userData/ktv/songs). Models & venv stay in the default ktv root.',
  body: Type.Object({
    dir: Type.String({ description: 'custom absolute directory; empty string restores default' }),
  }),
  response: {
    200: KtvConfigResponseSchema,
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

const ArtifactsClearData = Type.Object({
  /** 已删除产物文件数量 */
  cleared: Type.Integer({ description: 'number of artifact files removed' }),
});

const ArtifactsClearResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: ArtifactsClearData,
  },
  { description: 'Response schema for clearing a song artifacts' },
);

export const artifactsClearSchema = {
  tags: [API_PREFIX],
  summary: 'Clear analyzed artifacts for a song',
  description:
    'Delete all cached analysis products for one song (stem variants, transcripts) in the current KTV ' +
    'artifacts/lyrics directory and reset its DB analysis state, so the next analyze run re-does separation ' +
    'from scratch (e.g. after a codec/stems mapping fix).',
  body: Type.Object({
    hash: Type.String({ description: 'song hash whose artifacts should be removed' }),
  }),
  response: {
    200: ArtifactsClearResponseSchema,
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export type ScanKtvBody = Static<typeof scanSchema.body>;
export type GetKtvPageQuery = Static<typeof pageSchema.querystring>;
export type AnalyzeKtvBody = Static<typeof analyzeSchema.body>;
export type CancelKtvBody = Static<typeof cancelSchema.body>;
export type ShiftKtvBody = Static<typeof shiftSchema.body>;

/* ---------- 演唱评分（排行/VS） ---------- */

const ScoreRecordSchema = Type.Object({
  id: Type.String({ description: 'record id' }),
  songHash: Type.String({ description: 'song hash' }),
  songTitle: Type.String({ description: 'song title' }),
  singer: Type.String({ description: 'performer name (empty = anonymous)' }),
  score: Type.Number({ description: 'final score (0-100)' }),
  mode: Type.Union([Type.Literal('solo'), Type.Literal('duet')], { description: 'solo | duet' }),
  createdAt: Type.Integer({ format: 'int64', description: 'created timestamp' }),
});

const ScoreAddResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: ScoreRecordSchema,
  },
  { description: 'Response schema for score add' },
);

const ScoreListResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: Type.Array(ScoreRecordSchema),
  },
  { description: 'Response schema for score list' },
);

/** 演唱结束提交最终分 */
export const scoreAddSchema = {
  tags: [API_PREFIX],
  summary: 'Add KTV performance score',
  description: 'Submit final score after a performance (rank/VS data source)',
  body: Type.Object({
    songHash: Type.String({ description: 'song hash' }),
    songTitle: Type.Optional(Type.String({ description: 'song title' })),
    singer: Type.Optional(Type.String({ description: 'performer name' })),
    score: Type.Number({ minimum: 0, maximum: 100, description: 'final score' }),
    mode: Type.Optional(Type.Union([Type.Literal('solo'), Type.Literal('duet')])),
  }),
  response: {
    200: ScoreAddResponseSchema,
    500: ResponseErrorSchema,
  },
};

/** 排行榜：range=today|week|all + 可选关键词 */
export const scoreRankSchema = {
  tags: [API_PREFIX],
  summary: 'KTV score rank',
  description: 'Top scores by time range (today/week/all), optional keyword on song title',
  querystring: Type.Object({
    range: Type.Optional(Type.Union([Type.Literal('today'), Type.Literal('week'), Type.Literal('all')])),
    kw: Type.Optional(Type.String()),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  }),
  response: {
    200: ScoreListResponseSchema,
    500: ResponseErrorSchema,
  },
};

/** 同曲 VS：某首歌全部历史成绩（按分数降序） */
export const scoreBySongSchema = {
  tags: [API_PREFIX],
  summary: 'KTV score history of one song',
  description: 'All scores of a song (VS compare), optional singer filter',
  querystring: Type.Object({
    singer: Type.Optional(Type.String()),
  }),
  params: Type.Object({
    hash: Type.String({ description: 'song hash' }),
  }),
  response: {
    200: ScoreListResponseSchema,
    500: ResponseErrorSchema,
  },
};

export type ScoreAddKtvBody = Static<typeof scoreAddSchema.body>;
export type ScoreRankKtvQuery = Static<typeof scoreRankSchema.querystring>;
