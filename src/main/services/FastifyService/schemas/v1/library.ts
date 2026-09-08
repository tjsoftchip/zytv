import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

import { PageQuery, ResponseErrorSchema, ResponseSuccessSchema, StringEnum } from '../base';

const API_PREFIX = 'library';

/** 媒体源记录（见 @shared/types/library IMediaSource） */
const SourceSchema = Type.Object({
  id: Type.String({ description: 'source id（兼作入库条目 siteId）' }),
  name: Type.String({ description: '展示名' }),
  type: StringEnum(['local', 'smb', 'nfs', 'webdav']),
  path: Type.String({ description: '扫描根目录/地址' }),
  isActive: Type.Boolean({ description: '是否启用' }),
  lastScannedAt: Type.Optional(Type.Integer({ format: 'int64', description: '最近扫描完成时间(ms)' })),
  createdAt: Type.Integer({ format: 'int64', description: '创建时间(ms)' }),
});

/** 媒体条目（tbl_media 行；page 行带 episodeCount，tv detail 带 episodes） */
const MediaEntrySchema = Type.Object({
  id: Type.String(),
  siteId: Type.String(),
  kind: Type.Optional(Type.String({ description: 'movie / tv / episode' })),
  parentId: Type.Optional(Type.String()),
  epIndex: Type.Optional(Type.Integer()),
  episodeCount: Type.Optional(Type.Integer({ description: 'tv 行集数（page 接口聚合）' })),
  episodes: Type.Optional(Type.Array(Type.Any(), { description: 'tv detail 的集列表' })),
  path: Type.String(),
  name: Type.String(),
  type: Type.Optional(Type.String()),
  year: Type.Optional(Type.Integer()),
  poster: Type.Optional(Type.String()),
  blurb: Type.Optional(Type.String()),
  score: Type.Optional(Type.String()),
  director: Type.Optional(Type.String()),
  actor: Type.Optional(Type.String()),
  content: Type.Optional(Type.String()),
  isScraped: Type.Optional(Type.Boolean()),
  createdAt: Type.Optional(Type.Integer({ format: 'int64' })),
  updatedAt: Type.Optional(Type.Integer({ format: 'int64' })),
});

const SourceResponse = Type.Object({
  ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
  data: SourceSchema,
});

const ok = (data: unknown) =>
  Type.Object({
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: data as never,
  });

/** GET /source —— 媒体源列表 */
export const librarySourceListSchema = {
  tags: [API_PREFIX],
  summary: 'List media sources',
  response: {
    200: Type.Object({
      ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
      data: Type.Array(SourceSchema),
    }),
    500: ResponseErrorSchema,
  },
};

/** POST /source —— 新增媒体源 */
export const librarySourceAddSchema = {
  tags: [API_PREFIX],
  summary: 'Add media source',
  body: Type.Object({
    name: Type.String({ minLength: 1, description: '展示名' }),
    type: StringEnum(['local', 'smb', 'nfs', 'webdav']),
    path: Type.String({ minLength: 1, description: '扫描根目录' }),
    isActive: Type.Optional(Type.Boolean({ default: true })),
  }),
  response: { 200: SourceResponse, 500: ResponseErrorSchema },
};

/** PUT /source/:id —— 更新媒体源 */
export const librarySourcePutSchema = {
  tags: [API_PREFIX],
  summary: 'Update media source',
  params: Type.Object({ id: Type.String() }),
  body: Type.Partial(
    Type.Object({
      name: Type.String({ minLength: 1 }),
      type: StringEnum(['local', 'smb', 'nfs', 'webdav']),
      path: Type.String({ minLength: 1 }),
      isActive: Type.Boolean(),
    }),
  ),
  response: { 200: SourceResponse, 500: ResponseErrorSchema },
};

/** DELETE /source —— 删除媒体源（id 缺省清空全部） */
export const librarySourceDeleteSchema = {
  tags: [API_PREFIX],
  summary: 'Delete media sources',
  body: Type.Object({ id: Type.Optional(Type.Array(Type.String())) }),
  response: {
    200: Type.Object({
      ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
      data: Type.Integer({ description: '实际删除数量' }),
    }),
    500: ResponseErrorSchema,
  },
};

/** POST /scan —— 按源/目录扫描入库（算法复用 film/media/utils/mediaScan） */
export const libraryScanSchema = {
  tags: [API_PREFIX],
  summary: 'Scan a media source or dir into library',
  body: Type.Object({
    sourceId: Type.Optional(
      Type.String({ description: '媒体源 id（与 dir 二选一；提供时以源 path 扫描、siteId=源 id）' }),
    ),
    dir: Type.Optional(Type.String({ description: '直接扫描目录（与 sourceId 二选一）' })),
    force: Type.Optional(Type.Boolean({ default: false, description: '强制重刮削（忽略 nfo 缓存）' })),
  }),
  response: {
    200: Type.Object({
      ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
      data: Type.Object({
        total: Type.Integer({ description: '发现的视频文件数' }),
        scraped: Type.Integer({ description: '成功刮削数' }),
        failed: Type.Integer({ description: '失败数' }),
      }),
    }),
    500: ResponseErrorSchema,
  },
};

/** GET /page —— 分页列表（顶层 movie/tv，tv 带集数） */
export const libraryPageSchema = {
  tags: [API_PREFIX],
  summary: 'Library page (top-level movie/tv)',
  querystring: Type.Partial(
    Type.Object({
      kw: Type.String({ description: '关键词' }),
      kind: Type.String({ description: 'movie | tv' }),
      siteId: Type.String({ description: '按源过滤（媒体源 / 影视站点 id）' }),
      ...PageQuery,
    }),
  ),
  response: {
    200: Type.Object({
      ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
      data: Type.Object({
        list: Type.Array(MediaEntrySchema),
        total: Type.Number({ description: '总数' }),
      }),
    }),
    500: ResponseErrorSchema,
  },
};

/** GET /:id —— 详情（tv 附带 episodes） */
export const libraryDetailSchema = {
  tags: [API_PREFIX],
  summary: 'Media detail (tv includes episodes)',
  params: Type.Object({ id: Type.String() }),
  response: { 200: ok(MediaEntrySchema), 500: ResponseErrorSchema },
};

/** POST /rescrape —— 单条手动纠错重刮（忽略 nfo 缓存；可选 name 覆盖豆瓣检索名） */
export const libraryRescrapeSchema = {
  tags: [API_PREFIX],
  summary: 'Rescrape a single library item',
  description: '手动纠错：按条目原视频路径强制重刮；可选 name 作为豆瓣检索名覆盖（文件名解析不准时用）',
  body: Type.Object({
    id: Type.String({ description: 'tbl_media 条目 id（movie 顶层行 / tv 节目行）' }),
    name: Type.Optional(Type.String({ description: '纠错后的正确片名（豆瓣检索用）' })),
  }),
  response: {
    200: ok(
      Type.Object({
        isScraped: Type.Boolean({ description: '是否命中豆瓣并回写' }),
        name: Type.String(),
        year: Type.Optional(Type.Number()),
      }),
    ),
    500: ResponseErrorSchema,
  },
};

export type LibrarySourceAddBody = Static<typeof librarySourceAddSchema.body>;
export type LibrarySourcePutBody = Static<typeof librarySourcePutSchema.body>;
export type LibrarySourcePutParams = Static<typeof librarySourcePutSchema.params>;
export type LibrarySourceDeleteBody = Static<typeof librarySourceDeleteSchema.body>;
export type LibraryScanBody = Static<typeof libraryScanSchema.body>;
export type LibraryRescrapeBody = Static<typeof libraryRescrapeSchema.body>;
export type LibraryPageQuery = Static<typeof libraryPageSchema.querystring>;
export type LibraryDetailParams = Static<typeof libraryDetailSchema.params>;
