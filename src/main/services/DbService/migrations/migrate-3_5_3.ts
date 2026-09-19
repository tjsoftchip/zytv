import type { IOrm, ISchemas } from '@shared/types/db';
import { sql } from 'drizzle-orm';

/**
 * KTV 演唱评分排行（功能 6 数据层）：
 * 新表 tbl_ktv_score —— 每次演唱结束落一条最终分，支撑排行榜（今日/本周/总榜）
 * 与同曲 VS 对比。singer 为演唱者输入名（非曲库 artist），空 = 未署名。
 *
 * 幂等性：表已存在（IF NOT EXISTS）则跳过。
 */
const migrate = async (orm: IOrm, _schemas: ISchemas): Promise<void> => {
  await orm.run(sql`
    CREATE TABLE IF NOT EXISTS tbl_ktv_score (
      id         TEXT PRIMARY KEY,
      songHash   TEXT NOT NULL,                 -- 曲库歌曲哈希（tbl_ktv_songs.id）
      songTitle  TEXT DEFAULT '' NOT NULL,
      singer     TEXT DEFAULT '' NOT NULL,      -- 演唱者署名（'' = 未署名）
      score      REAL DEFAULT 0 NOT NULL,       -- 分析最终分（0-100）
      mode       TEXT DEFAULT 'solo' NOT NULL,  -- solo=独唱 | duet=合唱
      createdAt  INTEGER DEFAULT (strftime('%s', 'now') * 1000)
    );
  `);
  // 排行榜查询：按时间范围聚合
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_ktv_score_created ON tbl_ktv_score (createdAt);`);
  // VS 对比：同曲同人历史成绩
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_ktv_score_song ON tbl_ktv_score (songHash, singer);`);
};

export default migrate;
