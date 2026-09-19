import type { IOrm, ISchemas } from '@shared/types/db';
import { sql } from 'drizzle-orm';

/**
 * 多设备同步观看进度 + 追剧订阅（数据层）：
 * - tbl_history 增加 deviceId（产生该记录的设备名，同步冲突判定用）与
 *   syncVersion（Lamport 时间戳，增量同步排序用）
 * - 新表 tbl_subscribe（追剧订阅：videoId/siteSource 定位，lastIndex 记录
 *   已看集数，lastCheckAt/notifyEnabled 支撑定时检测更新与通知开关）
 *
 * 幂等性：列已存在则跳过；表已存在（IF NOT EXISTS）则跳过。
 */
const migrate = async (orm: IOrm, _schemas: ISchemas): Promise<void> => {
  // 全新库由 init migrate 按 schemas/history.ts 建表（已含新列），仅当表存在时才需补列
  const tblRaw = (await orm.run(
    sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tbl_history'`,
  )) as unknown;
  const tblRows = (tblRaw as { rows?: unknown[] }).rows ?? (tblRaw as unknown[]);
  if (Array.isArray(tblRows) && tblRows.length > 0) {
    const raw = (await orm.run(sql`PRAGMA table_info(tbl_history)`)) as unknown;
    const rows = (raw as { rows?: { name: string }[] }).rows ?? (raw as { name: string }[]);
    const columnNames = new Set((Array.isArray(rows) ? rows : []).map((c) => c.name));

    const addColumnIfMissing = async (column: string, definition: string): Promise<void> => {
      if (columnNames.has(column)) return;
      await orm.run(sql.raw(`ALTER TABLE tbl_history ADD COLUMN ${column} ${definition}`));
    };

    // deviceId 默认空串：旧记录无设备信息，同步时视为"未知来源"，冲突判定退化为 updatedAt
    await addColumnIfMissing('deviceId', `TEXT NOT NULL DEFAULT ''`);
    // syncVersion 默认 0：存量记录在首次同步时按 updatedAt 回填排序权重
    await addColumnIfMissing('syncVersion', `INTEGER NOT NULL DEFAULT 0`);
  }

  await orm.run(sql`
    CREATE TABLE IF NOT EXISTS tbl_subscribe (
      id             TEXT PRIMARY KEY,
      videoId        TEXT NOT NULL,
      siteSource     TEXT NOT NULL,
      videoName      TEXT,
      videoImage     TEXT,
      lastIndex      INTEGER DEFAULT 0,          -- 已看到的集数（1 起，0=未开始）
      totalIndex     INTEGER DEFAULT 0,          -- 最近一次检测到的总集数（0=未知）
      lastCheckAt    INTEGER DEFAULT 0,          -- 上次检测更新时间（ms）
      notifyEnabled  INTEGER DEFAULT 1,          -- 0 = 不提醒, 1 = 提醒
      createdAt      INTEGER DEFAULT (strftime('%s', 'now') * 1000),
      updatedAt      INTEGER DEFAULT (strftime('%s', 'now') * 1000)
    );
  `);
  // 同一站点同一视频只允许一条订阅
  await orm.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_subscribe_video ON tbl_subscribe (siteSource, videoId);`);
};

export default migrate;
