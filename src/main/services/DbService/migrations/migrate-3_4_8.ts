import type { IOrm, ISchemas } from '@shared/types/db';
import { sql } from 'drizzle-orm';

const migrate = async (orm: IOrm, _schemas: ISchemas): Promise<void> => {
  /**
   * tbl_media: 本地媒体库（刮削结果缓存）
   */
  await orm.run(sql`
      CREATE TABLE IF NOT EXISTS tbl_media (
        id        TEXT PRIMARY KEY,
        siteId    TEXT NOT NULL,
        path      TEXT NOT NULL,
        name      TEXT NOT NULL,
        type      TEXT DEFAULT '',
        year      INTEGER DEFAULT 0,
        poster    TEXT DEFAULT '',
        blurb     TEXT DEFAULT '',
        score     TEXT DEFAULT '',
        director  TEXT DEFAULT '',
        actor     TEXT DEFAULT '',
        content   TEXT DEFAULT '',
        isScraped INTEGER DEFAULT 0,
        createdAt INTEGER DEFAULT (strftime('%s', 'now') * 1000),
        updatedAt INTEGER DEFAULT (strftime('%s', 'now') * 1000)
      );
    `);
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_media_site ON tbl_media (siteId);`);
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_media_path ON tbl_media (path);`);
};

export default migrate;
