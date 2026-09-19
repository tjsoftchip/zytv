import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

import { PageQuery, ResponseErrorSchema, ResponseSuccessSchema } from '../../base';

const API_PREFIX = 'moment';

const SubscribeSchema = Type.Object({
  id: Type.String({ description: 'id' }),
  videoId: Type.String({ description: 'video id' }),
  siteSource: Type.String({ description: 'site source key' }),
  videoName: Type.Union([Type.String(), Type.Null()], { description: 'video name' }),
  videoImage: Type.Union([Type.String(), Type.Null()], { description: 'video image' }),
  lastIndex: Type.Integer({ format: 'int32', description: 'last watched episode index (1-based, 0 = none)' }),
  totalIndex: Type.Integer({ format: 'int32', description: 'latest known total episodes (0 = unknown)' }),
  lastCheckAt: Type.Integer({ format: 'int64', description: 'last update-check timestamp (ms)' }),
  notifyEnabled: Type.Boolean({ description: 'notify on update' }),
  createdAt: Type.Integer({ format: 'int64', description: 'created timestamp' }),
  updatedAt: Type.Integer({ format: 'int64', description: 'updated timestamp' }),
});

const SubscribeResponse = Type.Omit(SubscribeSchema, []);

const SubscribeListResponse = Type.Object({
  list: Type.Array(SubscribeResponse),
  total: Type.Optional(Type.Integer({ format: 'int32' })),
});

const SubscribeResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: Type.Union([SubscribeResponse, Type.Object({}, { additionalProperties: false })], {
      description: 'Subscribe data',
    }),
  },
  { description: 'Response schema for Subscribe response' },
);

const SubscribeListResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: SubscribeListResponse,
  },
  { description: 'Response schema for Subscribe list' },
);

const SubscribeArrayResponseSchema = Type.Object(
  {
    ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
    data: Type.Array(SubscribeResponse),
  },
  { description: 'Response schema for Subscribe array' },
);

export const addSchema = {
  tags: [API_PREFIX],
  summary: 'Add subscribe',
  description: 'Subscribe a series for update checking (idempotent by siteSource+videoId)',
  body: Type.Object({
    videoId: Type.String({ description: 'video id' }),
    siteSource: Type.String({ description: 'site source key' }),
    videoName: Type.Optional(Type.Union([Type.String(), Type.Null()], { description: 'video name' })),
    videoImage: Type.Optional(Type.Union([Type.String(), Type.Null()], { description: 'video image' })),
    lastIndex: Type.Optional(Type.Integer({ format: 'int32', minimum: 0, description: 'last watched index' })),
    totalIndex: Type.Optional(Type.Integer({ format: 'int32', minimum: 0, description: 'known total episodes' })),
  }),
  response: {
    200: SubscribeArrayResponseSchema,
    500: ResponseErrorSchema,
  },
};

export const deleteSchema = {
  tags: [API_PREFIX],
  summary: 'Delete subscribes',
  description: 'Unsubscribe by ids, or by joint siteSource+videoId',
  body: Type.Partial(
    Type.Object({
      id: Type.Array(Type.String(), { description: 'ids' }),
      siteSource: Type.String({ description: 'site source key' }),
      videoId: Type.String({ description: 'video id' }),
    }),
  ),
  response: {
    200: ResponseSuccessSchema,
    500: ResponseErrorSchema,
  },
};

export const putSchema = {
  tags: [API_PREFIX],
  summary: 'Update subscribes',
  description: 'Update subscribe records by ids (lastIndex / notifyEnabled / totalIndex)',
  body: Type.Object({
    id: Type.Array(Type.String(), { description: 'ids' }),
    doc: Type.Partial(Type.Omit(SubscribeSchema, ['id', 'siteSource', 'videoId', 'createdAt', 'updatedAt'])),
  }),
  response: {
    200: SubscribeArrayResponseSchema,
    500: ResponseErrorSchema,
  },
};

export const pageSchema = {
  tags: [API_PREFIX],
  summary: 'Get subscribe list',
  description: 'Get subscribe list with pagination and keyword filtering',
  querystring: Type.Partial(
    Type.Object({
      kw: Type.String({ description: 'search keyword' }),
      ...PageQuery,
    }),
  ),
  response: {
    200: SubscribeListResponseSchema,
    500: ResponseErrorSchema,
  },
};

/** 查询是否已订阅（详情页按钮态） */
export const findDetailSchema = {
  tags: [API_PREFIX],
  summary: 'Find subscribe',
  description: 'Find a subscribe record by siteSource+videoId',
  querystring: Type.Object({
    siteSource: Type.String({ description: 'site source key' }),
    videoId: Type.String({ description: 'video id' }),
  }),
  response: {
    200: SubscribeResponseSchema,
    500: ResponseErrorSchema,
  },
};

/** 订阅详情（by id） */
export const getDetailSchema = {
  tags: [API_PREFIX],
  summary: 'Get detail',
  description: 'Get subscribe detail by id',
  params: Type.Object({
    id: Type.String({ description: 'id' }),
  }),
  response: {
    200: SubscribeResponseSchema,
    500: ResponseErrorSchema,
  },
};

/** 有更新的订阅数（TV 首页横幅） */
export const updatesCountSchema = {
  tags: [API_PREFIX],
  summary: 'Count updated subscribes',
  description: 'Count subscribes whose known totalIndex exceeds lastIndex (new episodes available)',
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          count: Type.Integer({ format: 'int32', description: 'subscribes with new episodes' }),
        }),
      },
      { description: 'Response schema for updates count' },
    ),
    500: ResponseErrorSchema,
  },
};

export type AddSubscribeBody = Static<typeof addSchema.body>;
export type DeleteSubscribeBody = Static<typeof deleteSchema.body>;
export type PutSubscribeBody = Static<typeof putSchema.body>;
export type GetSubscribePageQuery = Static<typeof pageSchema.querystring>;
export type FindSubscribeDetailQuery = Static<typeof findDetailSchema.querystring>;
