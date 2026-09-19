import { isArray, isArrayEmpty } from '@shared/modules/validate';
import type { IModels, IOrm, ISchemas } from '@shared/types/db';
import type { SQLWrapper } from 'drizzle-orm';
import { and, count, desc, eq, gt, inArray, like, max, sql } from 'drizzle-orm';

export default {
  // Retrieves all records
  async all(orm: IOrm, schemas: ISchemas) {
    return orm.select().from(schemas.history);
  },

  // Updates records by ID and returns the updated rows
  async update(orm: IOrm, schemas: ISchemas, ids: Array<string>, doc: IModels['history']) {
    return await orm.update(schemas.history).set(doc).where(inArray(schemas.history.id, ids)).returning();
  },

  // Deletes all records
  async clear(orm: IOrm, schemas: ISchemas) {
    return await orm.delete(schemas.history);
  },

  // Retrieves a single record by its ID
  async get(orm: IOrm, schemas: ISchemas, id: string) {
    const [res] = await orm.select().from(schemas.history).where(eq(schemas.history.id, id));
    return res;
  },

  // Retrieves records matching specified fields with optional pagination
  async getByField(
    orm: IOrm,
    schemas: ISchemas,
    condition: Partial<{ [K in keyof IModels['history']]: any } & { page: number; pageSize: number }> = {},
  ) {
    const { page, pageSize, ...filterFields } = condition;
    const conds = Object.entries(filterFields).map(([k, v]) =>
      Array.isArray(v) ? inArray(schemas.history[k], v) : eq(schemas.history[k], v),
    );

    let query = orm
      .select()
      .from(schemas.history)
      .where(conds.length ? and(...conds) : sql`true`) as any;
    if (page && pageSize) {
      query = query.limit(pageSize).offset((page - 1) * pageSize);
    }

    const res = await query;
    return res;
  },

  // Clears the table and inserts new records
  async set(orm: IOrm, schemas: ISchemas, doc: Array<IModels['history']>) {
    await orm.delete(schemas.history);
    return await orm.insert(schemas.history).values(doc);
  },

  // Adds a new record and returns the inserted row
  async add(orm: IOrm, schemas: ISchemas, doc: IModels['history']) {
    return await orm.insert(schemas.history).values(doc).returning();
  },

  // Removes records by ID
  async remove(orm: IOrm, schemas: ISchemas, ids: Array<string>) {
    return await orm.delete(schemas.history).where(inArray(schemas.history.id, ids));
  },

  // Removes records matching specified fields
  async removeByField(orm: IOrm, schemas: ISchemas, condition: Partial<{ [K in keyof IModels['history']]: any }> = {}) {
    const conds = Object.entries(condition).map(([k, v]) =>
      Array.isArray(v) ? inArray(schemas.history[k], v) : eq(schemas.history[k], v),
    );

    const query = orm.delete(schemas.history).where(conds.length ? and(...conds) : sql`true`);

    const res = await query;
    return res;
  },

  // Retrieves a paginated list of records with optional keyword and type search
  async page(
    orm: IOrm,
    schemas: ISchemas,
    page: number = 1,
    pageSize: number = 20,
    kw?: string,
    type?: IModels['history']['type'][],
  ) {
    const conditions: SQLWrapper[] = [];
    if (kw) {
      conditions.push(like(schemas.history.videoName, `%${kw}%`));
    }

    if (isArray(type) && !isArrayEmpty(type)) {
      conditions.push(inArray(schemas.history.type, type));
    }

    const dataBaseQuery = orm.select().from(schemas.history);
    const dataConditionQuery = conditions.length > 0 ? dataBaseQuery.where(and(...conditions)) : dataBaseQuery;
    const dataQuery = dataConditionQuery
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .orderBy(desc(schemas.history.updatedAt));
    const list = await dataQuery;

    const countBaseQuery = orm.select({ count: count() }).from(schemas.history);
    const countConditionQuery = conditions.length > 0 ? countBaseQuery.where(and(...conditions)) : countBaseQuery;
    const countQuery = await countConditionQuery;
    const total = countQuery[0]?.count || 0;

    return { list, total };
  },

  // 多设备同步：取出 syncVersion 大于指定版本的全部记录（增量 pull）
  async sinceVersion(orm: IOrm, schemas: ISchemas, version: number) {
    return orm.select().from(schemas.history).where(gt(schemas.history.syncVersion, version));
  },

  // 多设备同步：当前最大 syncVersion（下次增量 pull 的游标）
  async maxSyncVersion(orm: IOrm, schemas: ISchemas) {
    const [res] = await orm.select({ max: max(schemas.history.syncVersion) }).from(schemas.history);
    return res?.max ?? 0;
  },

  // 多设备同步：按 id 幂等写入远端记录（存在则整体覆盖，含 deviceId/syncVersion）
  async upsertSynced(orm: IOrm, schemas: ISchemas, docs: Array<IModels['history']>) {
    if (isArrayEmpty(docs)) return [];
    return orm
      .insert(schemas.history)
      .values(docs)
      .onConflictDoUpdate({
        target: schemas.history.id,
        set: {
          type: sql`excluded.type`,
          relateId: sql`excluded.relateId`,
          siteSource: sql`excluded.siteSource`,
          playEnd: sql`excluded.playEnd`,
          videoId: sql`excluded.videoId`,
          videoImage: sql`excluded.videoImage`,
          videoName: sql`excluded.videoName`,
          videoIndex: sql`excluded.videoIndex`,
          watchTime: sql`excluded.watchTime`,
          duration: sql`excluded.duration`,
          skipTimeInEnd: sql`excluded.skipTimeInEnd`,
          skipTimeInStart: sql`excluded.skipTimeInStart`,
          deviceId: sql`excluded.deviceId`,
          syncVersion: sql`excluded.syncVersion`,
          updatedAt: sql`excluded.updatedAt`,
        },
      })
      .returning();
  },
};
