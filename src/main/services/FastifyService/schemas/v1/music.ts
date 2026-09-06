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
  source: Type.String({ minLength: 1, description: '歌曲搜索源 id（内置平台 kw/kg/mg/wy 或 musicfree 插件）' }),
  id: Type.String({ minLength: 1, description: '歌曲 id' }),
  quality: Type.Optional(Type.String({ default: '320k', description: '音质档位' })),
  resolve: Type.Optional(Type.String({ description: '播放解析源 id（lx userApi 聚合源等；缺省用歌曲自身源解析）' })),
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
  headers: Type.Optional(
    Type.Record(Type.String(), Type.String(), { description: '取流所需请求头（防盗链 Referer/UA 等）' }),
  ),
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

/** 自定义聚合源记录（musicfree/userApi/http，设置页"音乐"分区增删/启停） */
const CustomSourceResponse = Type.Object({
  id: Type.String(),
  name: Type.String(),
  type: Type.Union([Type.Literal('musicfree'), Type.Literal('userApi'), Type.Literal('http')]),
  api: Type.String(),
  ext: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  isActive: Type.Boolean(),
  createdAt: Type.Integer(),
});

/** 自定义源新增/更新 body（更新时字段均可选） */
const CustomSourceBody = Type.Object({
  name: Type.String({ minLength: 1, description: '展示名' }),
  type: Type.Union([Type.Literal('musicfree'), Type.Literal('userApi'), Type.Literal('http')], {
    description: 'musicfree=自带搜索插件 | userApi=lx 脚本(仅解析) | http=HTTP 聚合接口',
  }),
  api: Type.String({ minLength: 1, description: '源地址' }),
  ext: Type.Optional(Type.String({ description: '附加 JSON 配置' })),
  isActive: Type.Optional(Type.Boolean({ default: true })),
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
    200: Type.Intersect([
      ResponseSuccessSchema,
      Type.Object({
        data: Type.Optional(
          Type.Object({
            builtin: Type.Array(SourceMetaResponse),
            custom: Type.Array(CustomSourceResponse),
          }),
        ),
      }),
    ]),
    500: ResponseErrorSchema,
  },
};

export const musicSourceAddSchema = {
  body: CustomSourceBody,
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(CustomSourceResponse) })]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const musicSourcePutSchema = {
  params: Type.Object({ id: Type.String({ description: '自定义源 id' }) }),
  body: Type.Partial(Type.Omit(CustomSourceBody, [])),
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(CustomSourceResponse) })]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const musicSourceDeleteSchema = {
  body: Type.Object({
    id: Type.Optional(Type.Array(Type.String(), { description: '要删除的 id 列表；缺省清空全部自定义源' })),
  }),
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(Type.Integer()) })]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

/** MusicFree 订阅导入结果 */
const MusicSubscriptionImportResponse = Type.Object({
  registered: Type.Integer({ description: '新注册插件数' }),
  skipped: Type.Integer({ description: '已存在跳过数' }),
  failed: Type.Array(Type.Object({ name: Type.String(), url: Type.String(), message: Type.String() }), {
    description: '导入失败的插件',
  }),
});

/** MusicFree 订阅导入（yuanli.json / musicfree.json 形态 { plugins: [{name,url}] }） */
export const musicSubscriptionImportSchema = {
  body: Type.Object({
    url: Type.String({ minLength: 1, description: 'MusicFree 订阅清单 URL' }),
  }),
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(MusicSubscriptionImportResponse) })]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

/**
 * 音频流式代理（audio src 直挂；支持 Range seek，服务端按 source+id 取流并透传防盗链头）。
 * querystring 不做 additionalProperties 限制：renderer 请求封装会对 GET 请求自动追加 `_t` 时间戳参数。
 */
export const musicStreamSchema = {
  querystring: Type.Object({
    source: Type.String({ minLength: 1, description: '歌曲搜索源 id' }),
    id: Type.String({ minLength: 1, description: '歌曲 id' }),
    quality: Type.Optional(Type.String({ default: '320k' })),
    resolve: Type.Optional(Type.String({ description: '播放解析源 id（lx userApi 聚合源等；缺省用歌曲自身源）' })),
  }),
  response: {
    200: Type.Any({ description: 'audio stream' }),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

/** 源健康检测结果（check 端点返回） */
const SourceCheckResult = Type.Object({
  id: Type.String(),
  name: Type.String(),
  type: Type.Union([Type.Literal('musicfree'), Type.Literal('userApi'), Type.Literal('http')]),
  ok: Type.Boolean(),
  message: Type.String(),
  autoStopped: Type.Boolean({ description: '是否因无效被自动停用' }),
});

/**
 * 源健康检测端点：?auto=1 时无效源自动停用（持久化）；?source= 可只检测单个源。
 * querystring 不做 additionalProperties 限制：renderer 请求封装会对 GET 请求自动追加 `_t` 时间戳参数。
 */
export const musicSourceCheckSchema = {
  querystring: Type.Object({
    auto: Type.Optional(Type.String({ default: '0' })),
    source: Type.Optional(Type.String({ description: '单个源 id（缺省检测全部已启用源）' })),
  }),
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(Type.Array(SourceCheckResult)) })]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

/**
 * 平台榜单歌曲端点：?source=kw&bang=<榜单id>（kw: 16热歌/17新歌/93飙升 等）。
 * 注意：querystring 不做 additionalProperties 限制——renderer 请求封装会对 GET 请求自动追加时间戳参数，
 * 严格校验将导致 400（与 SearchQuerySchema 保持一致）。
 */
export const musicBangSchema = {
  querystring: Type.Object({
    source: Type.Optional(
      Type.String({ default: 'kw', description: '平台源（kw 酷我 / kg 酷狗 / mg 咪咕 / wy 网易）' }),
    ),
    bang: Type.String({ minLength: 1, description: '榜单 id' }),
    pageSize: Type.Optional(Type.String({ default: '20' })),
  }),
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(SongPageResponse) })]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export type MusicBangQuery = Static<typeof musicBangSchema.querystring>;

/** 歌单歌曲快照（收藏语义；source:id 去重） */
const PlaylistSongResponse = Type.Object({
  id: Type.String(),
  name: Type.String(),
  singer: Type.String(),
  albumName: Type.Optional(Type.String()),
  interval: Type.Optional(Type.String()),
  picUrl: Type.Optional(Type.String()),
  source: Type.String(),
  hash: Type.Optional(Type.String()),
});

const PlaylistResponse = Type.Object({
  id: Type.String(),
  name: Type.String(),
  songs: Type.Array(PlaylistSongResponse),
  createdAt: Type.Integer(),
  updatedAt: Type.Integer(),
});

/** 自定义歌单（收藏）端点组 */
export const musicPlaylistListSchema = {
  response: {
    200: Type.Intersect([
      ResponseSuccessSchema,
      Type.Object({ data: Type.Optional(Type.Object({ playlists: Type.Array(PlaylistResponse) })) }),
    ]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const musicPlaylistAddSchema = {
  body: Type.Object({
    id: Type.Optional(Type.String({ description: '歌单 id（缺省默认收藏）' })),
    song: PlaylistSongResponse,
  }),
  response: {
    200: Type.Intersect([
      ResponseSuccessSchema,
      Type.Object({ data: Type.Optional(Type.Object({ added: Type.Boolean(), total: Type.Integer() })) }),
    ]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const musicPlaylistRemoveSongsSchema = {
  body: Type.Object({
    id: Type.Optional(Type.String({ description: '歌单 id（缺省默认收藏）' })),
    keys: Type.Array(Type.String({ description: '歌曲键 source:id（空数组=清空歌单）' })),
  }),
  response: {
    200: Type.Intersect([
      ResponseSuccessSchema,
      Type.Object({ data: Type.Optional(Type.Object({ removed: Type.Integer() })) }),
    ]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const musicPlaylistCreateSchema = {
  body: Type.Object({ name: Type.String({ minLength: 1 }) }),
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Optional(PlaylistResponse) })]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export const musicPlaylistRemoveSchema = {
  body: Type.Object({ id: Type.String({ minLength: 1 }) }),
  response: {
    200: Type.Intersect([
      ResponseSuccessSchema,
      Type.Object({ data: Type.Optional(Type.Object({ removed: Type.Boolean() })) }),
    ]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export type MusicPlaylistAddBody = Static<typeof musicPlaylistAddSchema.body>;
export type MusicPlaylistRemoveSongsBody = Static<typeof musicPlaylistRemoveSongsSchema.body>;
export type MusicPlaylistCreateBody = Static<typeof musicPlaylistCreateSchema.body>;
export type MusicPlaylistRemoveBody = Static<typeof musicPlaylistRemoveSchema.body>;

/** KTV 下载端点：把歌曲音频下载到 KTV 曲库目录 */
export const musicKtvDownloadSchema = {
  body: Type.Object({
    source: Type.String({ minLength: 1 }),
    id: Type.String({ minLength: 1 }),
    filename: Type.String({ minLength: 1, description: '保存文件名（含扩展名）' }),
  }),
  response: {
    200: Type.Intersect([
      ResponseSuccessSchema,
      Type.Object({ data: Type.Optional(Type.Object({ path: Type.String() })) }),
    ]),
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export type MusicKtvDownloadBody = Static<typeof musicKtvDownloadSchema.body>;

export type MusicSearchQuery = Static<typeof SearchQuerySchema>;
export type MusicSongUrlQuery = Static<typeof SongUrlQuerySchema>;
export type MusicLyricQuery = Static<typeof LyricQuerySchema>;
export type MusicStreamQuery = Static<typeof musicStreamSchema.querystring>;
export type MusicSourceCheckQuery = Static<typeof musicSourceCheckSchema.querystring>;
export type MusicSourceAddBody = Static<typeof CustomSourceBody>;
export type MusicSourcePutParams = Static<typeof musicSourcePutSchema.params>;
export type MusicSourcePutBody = Static<typeof musicSourcePutSchema.body>;
export type MusicSourceDeleteBody = Static<typeof musicSourceDeleteSchema.body>;
export type MusicSubscriptionImportBody = Static<typeof musicSubscriptionImportSchema.body>;
