import type { IOrm, ISchemas } from '@shared/types/db';
import { sql } from 'drizzle-orm';

/**
 * 媒体库两级模型（参考 Kodi）：
 * - kind：条目类型 movie / tv（目录聚合的剧集节目）/ episode（tv 下的一集）
 * - parentId：episode 指向所属 tv 条目；movie/tv 为空
 * 存量数据均为"单视频文件"条目，默认迁移为 movie（kind='movie'，parentId=''），
 * 扫描（scan）时按目录聚合自动将剧集目录升级为 tv + episode。
 */
const migrate = async (orm: IOrm, _schemas: ISchemas): Promise<void> => {
  await orm.run(sql`ALTER TABLE tbl_media ADD COLUMN kind TEXT NOT NULL DEFAULT 'movie';`);
  await orm.run(sql`ALTER TABLE tbl_media ADD COLUMN parentId TEXT NOT NULL DEFAULT '';`);
  await orm.run(sql`ALTER TABLE tbl_media ADD COLUMN epIndex INTEGER NOT NULL DEFAULT 0;`);
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_media_kind ON tbl_media (kind);`);
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_media_parent ON tbl_media (parentId);`);
};

export default migrate;
