import type { InferSelectModel } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * tbl_ktv_songs —— KTV 本地音乐库（移植自 Nightingale 的 song 表设计）
 * id 为 blake3 文件哈希 hex(16)，与上游一致保证分析缓存可复用
 */
export const ktvSongs = sqliteTable(
  'tbl_ktv_songs',
  {
    id: text('id').primaryKey().notNull(),
    path: text('path').notNull(),
    title: text('title').default('').notNull(),
    artist: text('artist').default('Unknown Artist').notNull(),
    album: text('album').default('').notNull(),
    durationSecs: real('durationSecs').default(0),
    size: integer('size').default(0),
    mtime: integer('mtime').default(0),
    // 流信息（KTV 视频源判定）：有视频轨=视频源（mpv 播放，可切伴音/原声/字幕）；无=纯音频
    hasVideo: integer('hasVideo', { mode: 'boolean' }).default(false),
    audioTrackCount: integer('audioTrackCount').default(0),
    subtitleTrackCount: integer('subtitleTrackCount').default(0),
    isAnalyzed: integer('isAnalyzed', { mode: 'boolean' }).default(false),
    language: text('language'),
    transcriptSource: text('transcriptSource'),
    key: text('key'),
    overrideKey: text('overrideKey'),
    tempo: real('tempo').default(1),
    keyOffset: integer('keyOffset').default(0),
    noStems: integer('noStems', { mode: 'boolean' }).default(false),
    error: text('error'),
    createdAt: integer('createdAt', { mode: 'number' })
      .default(sql`(strftime('%s', 'now') * 1000)`)
      .notNull(),
    updatedAt: integer('updatedAt', { mode: 'number' })
      .default(sql`(strftime('%s', 'now') * 1000)`)
      .$onUpdate(() => Date.now())
      .notNull(),
  },
  (table) => [
    index('idx_ktv_songs_path').on(table.path),
    index('idx_ktv_songs_title').on(table.title),
    index('idx_ktv_songs_artist').on(table.artist),
    index('idx_ktv_songs_analyzed').on(table.isAnalyzed),
  ],
);

export type KtvSongModel = InferSelectModel<typeof ktvSongs>;
