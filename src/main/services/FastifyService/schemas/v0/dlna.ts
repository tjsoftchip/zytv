import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

/** DLNA 流代理查询串：u=目标地址 base64url；h=headers JSON base64url（可选） */
export const StreamQuerySchema = Type.Object({
  u: Type.String({ minLength: 1, description: 'target media url (base64url)' }),
  h: Type.Optional(Type.String({ description: 'upstream request headers json (base64url)' })),
});

export type StreamQuery = Static<typeof StreamQuerySchema>;
