import { createClient } from '@libsql/client';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { describe, expect, it } from 'vitest';

import migrate from '../migrate-3_5_2';

/** 模拟旧版库：tbl_history 无 deviceId/syncVersion 列，且无 tbl_subscribe 表 */
const createOldSchemaDb = () => {
  const client = createClient({ url: ':memory:' });
  const orm = drizzle({ client, schema: {} });
  return { client, orm };
};

const createHistoryTable = async (orm: ReturnType<typeof drizzle>) => {
  await orm.run(sql`
    CREATE TABLE tbl_history (
      id              TEXT PRIMARY KEY,
      type            INTEGER NOT NULL,
      relateId        TEXT,
      siteSource      TEXT,
      playEnd         INTEGER DEFAULT 0,
      videoId         TEXT,
      videoImage      TEXT,
      videoName       TEXT,
      videoIndex      TEXT,
      watchTime       REAL DEFAULT 0,
      duration        REAL DEFAULT 0,
      skipTimeInEnd   REAL DEFAULT 0,
      skipTimeInStart REAL DEFAULT 0,
      createdAt       INTEGER DEFAULT (strftime('%s', 'now') * 1000),
      updatedAt       INTEGER DEFAULT (strftime('%s', 'now') * 1000)
    );
  `);
};

const getColumns = async (orm: ReturnType<typeof drizzle>, table: string): Promise<string[]> => {
  const raw = (await orm.run(sql`PRAGMA table_info(${sql.raw(table)})`)) as unknown;
  const rows = (raw as { rows?: { name: string }[] }).rows ?? (raw as { name: string }[]);
  return (Array.isArray(rows) ? rows : []).map((c) => c.name);
};

describe('migrate-3_5_2', () => {
  it('在旧表上添加 deviceId/syncVersion 列并建 tbl_subscribe 表', async () => {
    const { orm } = createOldSchemaDb();
    await createHistoryTable(orm);
    await migrate(orm as never, {} as never);

    const historyCols = await getColumns(orm, 'tbl_history');
    expect(historyCols).toContain('deviceId');
    expect(historyCols).toContain('syncVersion');

    const subscribeCols = await getColumns(orm, 'tbl_subscribe');
    expect(subscribeCols).toContain('videoId');
    expect(subscribeCols).toContain('siteSource');
    expect(subscribeCols).toContain('lastIndex');
    expect(subscribeCols).toContain('totalIndex');
    expect(subscribeCols).toContain('lastCheckAt');
    expect(subscribeCols).toContain('notifyEnabled');
  });

  it('存量记录 deviceId 默认空串、syncVersion 默认 0', async () => {
    const { orm } = createOldSchemaDb();
    await createHistoryTable(orm);
    await orm.run(sql`INSERT INTO tbl_history (id, type) VALUES ('h1', 1)`);
    await migrate(orm as never, {} as never);

    const row = (await orm.run(sql`SELECT deviceId, syncVersion FROM tbl_history WHERE id = 'h1'`)) as unknown;
    const rows = (row as { rows?: unknown[] }).rows ?? (row as unknown[]);
    const first = Array.isArray(rows) ? (rows[0] as Record<string, unknown>) : {};
    expect(first.deviceId).toBe('');
    expect(first.syncVersion).toBe(0);
  });

  it('幂等：重复执行不报错、不重复加列', async () => {
    const { orm } = createOldSchemaDb();
    await createHistoryTable(orm);
    await migrate(orm as never, {} as never);
    await migrate(orm as never, {} as never);

    const cols = await getColumns(orm, 'tbl_history');
    expect(cols.filter((c) => c === 'deviceId')).toHaveLength(1);
    expect(cols.filter((c) => c === 'syncVersion')).toHaveLength(1);
  });

  it('tbl_subscribe 唯一索引：同 siteSource+videoId 二次插入被忽略', async () => {
    const { orm } = createOldSchemaDb();
    await migrate(orm as never, {} as never);

    await orm.run(sql`INSERT INTO tbl_subscribe (id, videoId, siteSource) VALUES ('s1', 'v1', 'site1')`);
    // 第二次同 siteSource+videoId 插入应被唯一索引拒绝
    await expect(
      orm.run(sql`INSERT INTO tbl_subscribe (id, videoId, siteSource) VALUES ('s2', 'v1', 'site1')`),
    ).rejects.toThrow();
  });
});
