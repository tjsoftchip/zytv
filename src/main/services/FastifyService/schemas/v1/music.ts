import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

import { ResponseErrorSchema, ResponseSuccessSchema } from '../base';

/** 单条歌曲（search / 歌单内曲目通用） */
const SongSchema = Type.Object({
  id: Type.String({ description: '平台内歌曲 id' }),
  name: Type.String({ description: '歌曲名' }),
  singer: Type.String({ description: '歌手' }),
  albumName: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  interval: Type.Optional(Type.Union([Type.String(), Type.Null()], { description: 'mm:ss 时长' })),
  source: Type.String({ description: '源 id' }),
  picUrl: Type.Optional(Type.String()),
  qualitys: Type.Optional(Type.Array(Type.String(), { description: '可用音质' })),
});

/** 搜索请求参数 */
const SearchQuerySchema = Type.Object({
  keyword: Type.String({ minLength: 1, description: '搜索关键词' }),
  source: Type.Optional(Type.String({ default: 'kw', description: '源 id，缺省全部已接入源' })),
  pageNum: Type.Integer({ minimum: 1, default: 1 }),
  pageSize: Type.Integer({ minimum: 1, maximum: 50, default: 20 }),
});

/** 播放地址请求参数 */
const SongUrlQuerySchema = Type.Object({
  source: Type.String({ minLength: 1, description: '源 id' }),
  id: Type.String({ minLength: 1, description: '歌曲 id' }),
  quality: Type.Optional(Type.String({ default: '320k', description: '音质档位' })),
});

/** 歌词请求参数 */
const LyricQuerySchema = Type.Object({
  source: Type.String({ minLength: 1 }),
  id: Type.String({ minLength: 1 }),
});

const SongPageResponse = Type.Object({
  list: Type.Array(SongSchema),
  total: Type.Number(),
  page: Type.Number(),
  pageSize: Type.Number(),
});

const SongUrlResponse = Type.Object({
  url: Type.String(),
  quality: Type.String(),
});

const LyricResponse = Type.Object({
  lyric: Type.String(),
  tlyric: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  rlyric: Type.Optional(Type.Union([Type.String(), Type.Null()])),
});

/** 源元信息（源管理/设置页展示） */
const SourceMetaResponse = Type.Object({
  id: Type.String(),
  name: Type.String(),
  disabled: Type.Boolean(),
  implemented: Type.Boolean({ description: '该源是否已接入实现' }),
});

export const musicSearchSchema = {
  querystring: SearchQuerySchema,
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(SongPageResponse) })]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const musicSongUrlSchema = {
  querystring: SongUrlQuerySchema,
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(SongUrlResponse) })]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const musicLyricSchema = {
  querystring: LyricQuerySchema,
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(LyricResponse) })]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const musicSourcesSchema = {
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(Type.Array(SourceMetaResponse)) })]),
    500: ResponseErrorSchema,
  },
};

export type MusicSearchQuery = Static<typeof SearchQuerySchema>;
export type MusicSongUrlQuery = Static<typeof SongUrlQuerySchema>;
export type MusicLyricQuery = Static<typeof LyricQuerySchema>;
