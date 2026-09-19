import { randomUUID } from '@zy/crypto';
import type { InferSelectModel } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** 追剧订阅：videoId + siteSource 定位一部剧，定时检测集数更新并提醒 */
export const subscribe = sqliteTable('tbl_subscribe', {
  id: text('id')
    .$defaultFn(() => randomUUID())
    .primaryKey()
    .notNull(),
  videoId: text('videoId').notNull(),
  siteSource: text('siteSource').notNull(),
  videoName: text('videoName'),
  videoImage: text('videoImage'),
  /** 已看到的集数（1 起，0 = 未开始） */
  lastIndex: integer('lastIndex').default(0).notNull(),
  /** 最近一次检测到的总集数（0 = 未知） */
  totalIndex: integer('totalIndex').default(0).notNull(),
  /** 上次检测更新时间（ms） */
  lastCheckAt: integer('lastCheckAt').default(0).notNull(),
  /** 是否提醒更新（0 = 否, 1 = 是） */
  notifyEnabled: integer('notifyEnabled', { mode: 'boolean' }).default(true).notNull(),
  createdAt: integer('createdAt', { mode: 'number' })
    .default(sql`(strftime('%s', 'now') * 1000)`)
    .notNull(),
  updatedAt: integer('updatedAt', { mode: 'number' })
    .default(sql`(strftime('%s', 'now') * 1000)`)
    .$onUpdate(() => Date.now())
    .notNull(),
});

export type SubscribeModel = InferSelectModel<typeof subscribe>;
