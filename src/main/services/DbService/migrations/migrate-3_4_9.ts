import type { IOrm, ISchemas } from '@shared/types/db';
import { sql } from 'drizzle-orm';

const migrate = async (orm: IOrm, _schemas: ISchemas): Promise<void> => {
  /**
   * tbl_ktv_songs: KTV 本地音乐库（移植自 Nightingale song 表）
   * id 为 blake3 文件哈希 hex(16)，与上游一致保证分析缓存可复用
   */
  await orm.run(sql`
      CREATE TABLE IF NOT EXISTS tbl_ktv_songs (
        id               TEXT PRIMARY KEY,
        path             TEXT NOT NULL,
        title            TEXT DEFAULT '',
        artist           TEXT DEFAULT 'Unknown Artist',
        album            TEXT DEFAULT '',
        durationSecs     REAL DEFAULT 0,
        size             INTEGER DEFAULT 0,
        mtime            INTEGER DEFAULT 0,
        isAnalyzed       INTEGER DEFAULT 0,
        language         TEXT,
        transcriptSource TEXT,
        key              TEXT,
        overrideKey      TEXT,
        tempo            REAL DEFAULT 1,
        keyOffset        INTEGER DEFAULT 0,
        noStems          INTEGER DEFAULT 0,
        error            TEXT,
        createdAt        INTEGER DEFAULT (strftime('%s', 'now') * 1000),
        updatedAt        INTEGER DEFAULT (strftime('%s', 'now') * 1000)
      );
    `);
  // path 必须是 UNIQUE：scan upsert（onConflictDoUpdate target=path）依赖唯一约束
  await orm.run(sql`DROP INDEX IF EXISTS idx_ktv_songs_path;`);
  await orm.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_ktv_songs_path ON tbl_ktv_songs (path);`);
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_ktv_songs_title ON tbl_ktv_songs (title);`);
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_ktv_songs_artist ON tbl_ktv_songs (artist);`);
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_ktv_songs_analyzed ON tbl_ktv_songs (isAnalyzed);`);
};

export default migrate;
