import type { IOrm, ISchemas } from '@shared/types/db';
import { sql } from 'drizzle-orm';

/**
 * 媒体库两级模型（参考 Kodi）：
 * - kind：条目类型 movie / tv（目录聚合的剧集节目）/ episode（tv 下的一集）
 * - parentId：episode 指向所属 tv 条目；movie/tv 为空
 * 存量数据均为"单视频文件"条目，默认迁移为 movie（kind='movie'，parentId=''），
 * 扫描（scan）时按目录聚合自动将剧集目录升级为 tv + episode。
 *
 * 幂等性：tbl_media 若已按新 schema 建表（含 kind/parentId/epIndex 列），
 * 直接 ALTER ADD COLUMN 会因列已存在失败——先查 PRAGMA table_info 再决定是否 ALTER。
 */
const migrate = async (orm: IOrm, _schemas: ISchemas): Promise<void> => {
  // PRAGMA table_info 返回列元数据；兼容驱动裸数组与 { rows: [...] } 两种包装
  const raw = (await orm.run(sql`PRAGMA table_info(tbl_media)`)) as unknown;
  const rows = (raw as { rows?: { name: string }[] }).rows ?? (raw as { name: string }[]);
  const columnNames = new Set((Array.isArray(rows) ? rows : []).map((c) => c.name));

  const addColumnIfMissing = async (column: string, definition: string): Promise<void> => {
    if (columnNames.has(column)) return;
    await orm.run(sql.raw(`ALTER TABLE tbl_media ADD COLUMN ${column} ${definition}`));
  };

  await addColumnIfMissing('kind', `TEXT NOT NULL DEFAULT 'movie'`);
  await addColumnIfMissing('parentId', `TEXT NOT NULL DEFAULT ''`);
  await addColumnIfMissing('epIndex', `INTEGER NOT NULL DEFAULT 0`);
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_media_kind ON tbl_media (kind);`);
  await orm.run(sql`CREATE INDEX IF NOT EXISTS idx_media_parent ON tbl_media (parentId);`);
};

export default migrate;
