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
    /**
     * 条目类型（两级模型，参考 Kodi）：
     * - 'movie'：电影/单视频文件，path 为视频文件，点开直接播放
     * - 'tv'：剧集节目（目录聚合），path 为目录，集列表经 parentId 查询
     * - 'episode'：剧集的一集，parentId 指向所属 tv 条目
     */
    kind: text('kind').default('movie').notNull(),
    /** 父条目 id（episode → tv 节目）；movie/tv 为空 */
    parentId: text('parentId').default('').notNull(),
    /** 集序号（episode 排序用，从 1 起） */
    epIndex: integer('epIndex').default(0).notNull(),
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
  (table) => [
    index('idx_media_site').on(table.siteId),
    index('idx_media_path').on(table.path),
    index('idx_media_kind').on(table.kind),
    index('idx_media_parent').on(table.parentId),
  ],
);

export type MediaModel = InferSelectModel<typeof media>;
