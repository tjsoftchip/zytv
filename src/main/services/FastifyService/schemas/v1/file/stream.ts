import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

import { ResponseErrorSchema } from '../../base';

const API_PREFIX = 'file';

export const streamSchema = {
  tags: [API_PREFIX],
  summary: 'Stream file',
  description:
    'Stream a local file by absolute path, proxy a remote url, or stream an SMB share file, all with HTTP Range support for seeking',
  querystring: Type.Object(
    {
      path: Type.Optional(Type.String({ description: 'local file absolute path' })),
      url: Type.Optional(Type.String({ format: 'uri', description: 'remote url to proxy' })),
      authorization: Type.Optional(Type.String({ description: 'authorization header value for remote url' })),
      smb: Type.Optional(Type.String({ description: 'base64 encoded SMB connection config json' })),
      smbPath: Type.Optional(Type.String({ description: 'SMB share file path' })),
    },
    { additionalProperties: true },
  ),
  response: {
    200: Type.Any({ description: 'file stream' }),
    400: ResponseErrorSchema,
    404: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export type StreamQuery = Static<typeof streamSchema.querystring>;
