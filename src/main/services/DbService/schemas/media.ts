import { randomUUID } from '@zy/crypto';
import type { InferSelectModel } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const media = sqliteTable(
  'tbl_media',
  {
    id: text('id')
      .$defaultFn(() => randomUUID())
      .primaryKey()
      .notNull(),
    siteId: text('siteId').default('').notNull(),
    path: text('path').notNull(),
    name: text('name').notNull(),
    type: text('type').default(''),
    year: integer('year').default(0),
    poster: text('poster').default(''),
    blurb: text('blurb').default(''),
    score: text('score').default(''),
    director: text('director').default(''),
    actor: text('actor').default(''),
    content: text('content').default(''),
    isScraped: integer('isScraped', { mode: 'boolean' }).default(false),
    createdAt: integer('createdAt', { mode: 'number' })
      .default(sql`(strftime('%s', 'now') * 1000)`)
      .notNull(),
    updatedAt: integer('updatedAt', { mode: 'number' })
      .default(sql`(strftime('%s', 'now') * 1000)`)
      .$onUpdate(() => Date.now())
      .notNull(),
  },
  (table) => [index('idx_media_site').on(table.siteId), index('idx_media_path').on(table.path)],
);

export type MediaModel = InferSelectModel<typeof media>;
