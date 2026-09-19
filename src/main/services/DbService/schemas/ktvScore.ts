import { randomUUID } from '@zy/crypto';
import type { InferSelectModel } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** KTV 演唱评分：每次演唱结束落一条最终分（排行/VS 数据源），见 migrate-3_5_3 */
export const ktvScores = sqliteTable(
  'tbl_ktv_score',
  {
    id: text('id')
      .$defaultFn(() => randomUUID())
      .primaryKey()
      .notNull(),
    /** 曲库歌曲哈希（tbl_ktv_songs.id） */
    songHash: text('songHash').notNull(),
    songTitle: text('songTitle').default('').notNull(),
    /** 演唱者署名（'' = 未署名） */
    singer: text('singer').default('').notNull(),
    /** 分析最终分（0-100） */
    score: real('score').default(0).notNull(),
    /** solo=独唱 | duet=合唱 */
    mode: text('mode').default('solo').notNull(),
    createdAt: integer('createdAt', { mode: 'number' })
      .default(sql`(strftime('%s', 'now') * 1000)`)
      .notNull(),
  },
  (table) => [
    index('idx_ktv_score_created').on(table.createdAt),
    index('idx_ktv_score_song').on(table.songHash, table.singer),
  ],
);

export type KtvScoreModel = InferSelectModel<typeof ktvScores>;
