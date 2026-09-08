import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

import { PageQuery, ResponseErrorSchema, ResponseSuccessSchema } from '../../base';

const API_PREFIX = 'film';

const MediaSchema = Type.Object({
  id: Type.String({ description: 'id' }),
  siteId: Type.String({ description: 'site id' }),
  /** 条目类型：movie（单视频）/ tv（剧集节目，path 为目录）/ episode（剧集单集） */
  kind: Type.Optional(Type.String({ description: 'entry kind: movie / tv / episode' })),
  /** 父条目 id（episode → tv 节目） */
  parentId: Type.Optional(Type.String({ description: 'parent tv show id for episode' })),
  /** 集序号（episode 排序） */
  epIndex: Type.Optional(Type.Integer({ description: 'episode order index' })),
  /** 集数（tv 行展示用，由后端聚合统计） */
  episodeCount: Type.Optional(Type.Integer({ description: 'episode count of a tv show' })),
  /** 集列表（detail 接口对 tv 条目返回） */
  episodes: Type.Optional(
    Type.Array(Type.Object({}, { additionalProperties: true }), { description: 'episode rows of a tv show' }),
  ),
  path: Type.String({ description: 'file path (movie/episode) or dir path (tv)' }),
  name: Type.String({ description: 'media name' }),
  type: Type.Optional(Type.String({ description: 'media type (movie/tv/empty)' })),
  year: Type.Optional(Type.Integer({ format: 'int32', description: 'year' })),
  poster: Type.Optional(Type.String({ description: 'poster url' })),
  blurb: Type.Optional(Type.String({ description: 'blurb' })),
  score: Type.Optional(Type.String({ description: 'score' })),
  director: Type.Optional(Type.String({ description: 'director' })),
  actor: Type.Optional(Type.String({ description: 'actor' })),
  content: Type.Optional(Type.String({ description: 'content' })),
  isScraped: Type.Optional(Type.Boolean({ description: 'scraped flag' })),
  createdAt: Type.Optional(Type.Integer({ format: 'int64', description: 'created timestamp' })),
  updatedAt: Type.Optional(Type.Integer({ format: 'int64', description: 'updated timestamp' })),
});

const MediaResponse = Type.Omit(MediaSchema, []);

const MediaListResponse = Type.Object({
  list: Type.Array(MediaResponse),
  total: Type.Number({ description: 'Total count' }),
});

const MediaListResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: MediaListResponse,
  },
  { description: 'Response schema for Media list' },
);

export const scanSchema = {
  tags: [API_PREFIX],
  summary: 'Scan media library',
  description: 'Scan a local directory, scrape metadata (douban) and store into media library',
  body: Type.Object({
    siteId: Type.Optional(Type.String({ description: 'site id, optional for local files' })),
    dir: Type.String({ description: 'directory to scan' }),
    force: Type.Optional(
      Type.Boolean({ description: 'force re-scrape, skip nfo/db cache and scrape all files again' }),
    ),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          total: Type.Integer({ format: 'int32', description: 'total found files' }),
          scraped: Type.Integer({ format: 'int32', description: 'scraped count' }),
          failed: Type.Integer({ format: 'int32', description: 'failed count' }),
        }),
      },
      { description: 'Response schema for scan' },
    ),
    500: ResponseErrorSchema,
  },
};

export const pageSchema = {
  tags: [API_PREFIX],
  summary: 'Get media page',
  description: 'Get media library list with pagination and keyword filtering (top-level movie/tv entries only)',
  querystring: Type.Partial(
    Type.Object({
      kw: Type.String({ description: 'search keyword' }),
      kind: Type.String({ description: 'filter by kind: movie | tv' }),
      siteId: Type.String({ description: 'filter by source siteId (media source / film site)' }),
      ...PageQuery,
    }),
  ),
  response: {
    200: MediaListResponseSchema,
    500: ResponseErrorSchema,
  },
};

export const getDetailSchema = {
  tags: [API_PREFIX],
  summary: 'Get media detail',
  description: 'Get media by id',
  params: Type.Object({
    id: Type.String({ description: 'id' }),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: MediaResponse,
      },
      { description: 'Response schema for Media detail' },
    ),
    500: ResponseErrorSchema,
  },
};

export const scrapeSchema = {
  tags: [API_PREFIX],
  summary: 'Re-scrape media by id',
  description: 'Re-scrape metadata for given media ids (force: delete old nfo and scrape from douban again)',
  body: Type.Object({
    id: Type.Array(Type.String(), { description: 'media ids' }),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          scraped: Type.Integer({ format: 'int32', description: 'scraped count' }),
          failed: Type.Integer({ format: 'int32', description: 'failed count' }),
        }),
      },
      { description: 'Response schema for re-scrape' },
    ),
    500: ResponseErrorSchema,
  },
};

export const deleteSchema = {
  tags: [API_PREFIX],
  summary: 'Delete media',
  description: 'Delete media by id',
  body: Type.Object({
    id: Type.Optional(Type.Array(Type.String(), { description: 'id' })),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Null({ description: 'delete success' }),
      },
      {
        description: 'Response schema for delete media',
      },
    ),
    500: ResponseErrorSchema,
  },
};

export type ScanMediaBody = Static<typeof scanSchema.body>;
export type GetMediaPageQuery = Static<typeof pageSchema.querystring>;
export type GetMediaDetailParams = Static<typeof getDetailSchema.params>;
export type DeleteMediaBody = Static<typeof deleteSchema.body>;
export type ScrapeMediaBody = Static<typeof scrapeSchema.body>;
