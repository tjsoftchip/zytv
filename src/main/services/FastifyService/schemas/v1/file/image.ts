import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

import { ResponseErrorSchema } from '../../base';

const API_PREFIX = 'file';

export const imageSchema = {
  tags: [API_PREFIX],
  summary: 'Proxy remote image',
  description:
    'Proxy a remote image url (e.g. douban poster) with hotlink-protection referer headers, so posters render in the media library',
  querystring: Type.Object(
    {
      url: Type.String({ format: 'uri', description: 'remote image url to proxy' }),
    },
    { additionalProperties: true },
  ),
  response: {
    200: Type.Any({ description: 'image stream' }),
    400: ResponseErrorSchema,
    404: ResponseErrorSchema,
    500: ResponseErrorSchema,
  },
};

export type ImageQuery = Static<typeof imageSchema.querystring>;
