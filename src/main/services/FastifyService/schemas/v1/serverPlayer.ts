import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

import { ResponseErrorSchema, ResponseSuccessSchema } from '../base';

/** 服务器播放器：单曲播放（P0）；path 存在时直接播 KTV 本地文件，否则在线解析 source+id */
const PlayBody = Type.Object({
  source: Type.String({ minLength: 1 }),
  id: Type.String({ minLength: 1 }),
  name: Type.String({ default: '', description: '歌曲名（状态回显用）' }),
  singer: Type.String({ default: '', description: '歌手（状态回显用）' }),
  quality: Type.Optional(Type.String({ default: '320k' })),
  path: Type.Optional(Type.String({ description: 'KTV 本地文件路径（有则跳过在线解析直接播放）' })),
});

const TrackSchema = Type.Object({
  source: Type.String(),
  id: Type.String(),
  name: Type.String(),
  singer: Type.String(),
  path: Type.Optional(Type.String()),
});

const StatusDataSchema = Type.Object({
  playing: Type.Boolean(),
  current: Type.Union([TrackSchema, Type.Null()]),
  queue: Type.Array(TrackSchema),
});

/** POST /v1/server-player/play —— 服务器播放一首 */
export const serverPlayerPlaySchema = {
  body: PlayBody,
  response: {
    200: ResponseSuccessSchema,
    400: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

/** POST /v1/server-player/toggle —— 暂停/恢复 */
export const serverPlayerToggleSchema = {
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: Type.Object({ paused: Type.Boolean() }) })]),
    500: ResponseErrorSchema,
  },
};

/** POST /v1/server-player/next —— 播放下一条 */
export const serverPlayerNextSchema = {
  response: {
    200: ResponseSuccessSchema,
    500: ResponseErrorSchema,
  },
};

/** POST /v1/server-player/stop —— 停止 */
export const serverPlayerStopSchema = {
  response: {
    200: ResponseSuccessSchema,
    500: ResponseErrorSchema,
  },
};

/** GET /v1/server-player/status —— 当前状态（前端轮询） */
export const serverPlayerStatusSchema = {
  response: {
    200: Type.Intersect([ResponseSuccessSchema, Type.Object({ data: StatusDataSchema })]),
  },
};

export type ServerPlayerPlayBody = Static<typeof PlayBody>;
export type ServerPlayerStatusData = Static<typeof StatusDataSchema>;
