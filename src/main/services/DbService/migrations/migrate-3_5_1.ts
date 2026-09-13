import type { IOrm, ISchemas } from '@shared/types/db';
import { sql } from 'drizzle-orm';

/**
 * tbl_ktv_songs 增加流信息列（KTV 视频源判定）：
 * - hasVideo：容器内是否有视频轨（有=视频源，走 mpv；无=纯音频，流程不变）
 * - audioTrackCount：音频轨数量（≥2 = 伴音/原声可切换）
 * - subtitleTrackCount：字幕轨数量（内嵌歌词字幕）
 *
 * 幂等性：列已存在则跳过（新库直接按 schemas/ktv.ts 建表后无需 ALTER）。
 */
const migrate = async (orm: IOrm, _schemas: ISchemas): Promise<void> => {
  const raw = (await orm.run(sql`PRAGMA table_info(tbl_ktv_songs)`)) as unknown;
  const rows = (raw as { rows?: { name: string }[] }).rows ?? (raw as { name: string }[]);
  const columnNames = new Set((Array.isArray(rows) ? rows : []).map((c) => c.name));

  const addColumnIfMissing = async (column: string, definition: string): Promise<void> => {
    if (columnNames.has(column)) return;
    await orm.run(sql.raw(`ALTER TABLE tbl_ktv_songs ADD COLUMN ${column} ${definition}`));
  };

  await addColumnIfMissing('hasVideo', `INTEGER NOT NULL DEFAULT 0`);
  await addColumnIfMissing('audioTrackCount', `INTEGER NOT NULL DEFAULT 0`);
  await addColumnIfMissing('subtitleTrackCount', `INTEGER NOT NULL DEFAULT 0`);
};

export default migrate;
