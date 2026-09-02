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

export type ScanKtvBody = Static<typeof scanSchema.body>;
export type GetKtvPageQuery = Static<typeof pageSchema.querystring>;
export type AnalyzeKtvBody = Static<typeof analyzeSchema.body>;
export type CancelKtvBody = Static<typeof cancelSchema.body>;
