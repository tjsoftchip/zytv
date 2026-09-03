import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

import { ResponseErrorSchema, ResponseSuccessSchema } from '../../base';

const API_PREFIX = 'file';

export const listDirsSchema = {
  tags: [API_PREFIX],
  summary: 'List directories',
  description:
    'List immediate sub-directories of a path. Used by TV/Web modes where Electron IPC is unavailable (bridge.readDir HTTP fallback).',
  querystring: Type.Object({
    path: Type.Optional(Type.String({ description: 'absolute directory path, defaults to system home' })),
    depth: Type.Optional(Type.Number({ description: 'max recursion depth, 0 = current level only', default: 0 })),
    directoriesOnly: Type.Optional(
      Type.Boolean({ description: 'return directories only (exclude files)', default: true }),
    ),
  }),
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          path: Type.String({ description: 'resolved directory path' }),
          dirs: Type.Array(Type.String({ description: 'sub-directory absolute paths' })),
        }),
      },
      { description: 'Response schema for list dirs' },
    ),
    500: ResponseErrorSchema,
  },
};

export type ListDirsQuery = Static<typeof listDirsSchema.querystring>;
