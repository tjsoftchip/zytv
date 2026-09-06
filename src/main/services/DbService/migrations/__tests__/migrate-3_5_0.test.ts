import { createClient } from '@libsql/client';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { describe, expect, it } from 'vitest';

import migrate from '../migrate-3_5_0';

/** 模拟旧版 tbl_media（无 kind/parentId/epIndex 列），验证 3.5.0 迁移幂等可执行 */
const createOldSchemaDb = () => {
  const client = createClient({ url: ':memory:' });
  const orm = drizzle({ client, schema: {} });
  return { client, orm };
};

const createTable = async (orm: ReturnType<typeof drizzle>) => {
  await orm.run(sql`
    CREATE TABLE tbl_media (
      id TEXT PRIMARY KEY NOT NULL,
      siteId TEXT NOT NULL DEFAULT '',
      path TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT DEFAULT '',
      year INTEGER DEFAULT 0,
      poster TEXT DEFAULT '',
      blurb TEXT DEFAULT '',
      score TEXT DEFAULT '',
      director TEXT DEFAULT '',
      actor TEXT DEFAULT '',
      content TEXT DEFAULT '',
      isScraped INTEGER DEFAULT 0,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );
  `);
};

const getColumns = async (orm: ReturnType<typeof drizzle>): Promise<string[]> => {
  const raw = (await orm.run(sql`PRAGMA table_info(tbl_media)`)) as unknown;
  const rows = (raw as { rows?: { name: string }[] }).rows ?? (raw as { name: string }[]);
  return (Array.isArray(rows) ? rows : []).map((c) => c.name);
};

describe('migrate-3_5_0', () => {
  it('在旧表上添加 kind/parentId/epIndex 列并建索引', async () => {
    const { orm } = createOldSchemaDb();
    await createTable(orm);
    await migrate(orm as never, {} as never);

    const cols = await getColumns(orm);
    expect(cols).toContain('kind');
    expect(cols).toContain('parentId');
    expect(cols).toContain('epIndex');

    // 默认值验证：插入一行后 kind='movie'
    await orm.run(sql`INSERT INTO tbl_media (id, path, name, createdAt, updatedAt) VALUES ('x', '/a.mp4', 'a', 0, 0)`);
    const row = (await orm.run(sql`SELECT kind, parentId, epIndex FROM tbl_media WHERE id = 'x'`)) as unknown;
    const rows = (row as { rows?: unknown[] }).rows ?? (row as unknown[]);
    const first = Array.isArray(rows) ? (rows[0] as Record<string, unknown>) : {};
    expect(first.kind).toBe('movie');
    expect(first.parentId).toBe('');
    expect(first.epIndex).toBe(0);
  });

  it('幂等：列已存在时再次执行不报错（duplicate column 场景）', async () => {
    const { orm } = createOldSchemaDb();
    await createTable(orm);
    await migrate(orm as never, {} as never);
    // 第二次执行（模拟迁移重复/表已含新列）
    await expect(migrate(orm as never, {} as never)).resolves.toBeUndefined();
  });
});
