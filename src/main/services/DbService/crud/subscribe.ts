import type { IModels, IOrm, ISchemas } from '@shared/types/db';
import type { SQLWrapper } from 'drizzle-orm';
import { and, count, desc, eq, inArray, like, sql } from 'drizzle-orm';

export default {
  // Retrieves all records
  async all(orm: IOrm, schemas: ISchemas) {
    return orm.select().from(schemas.subscribe);
  },

  // Updates records by ID and returns the updated rows
  async update(orm: IOrm, schemas: ISchemas, ids: Array<string>, doc: Partial<IModels['subscribe']>) {
    return await orm.update(schemas.subscribe).set(doc).where(inArray(schemas.subscribe.id, ids)).returning();
  },

  // Deletes all records
  async clear(orm: IOrm, schemas: ISchemas) {
    return await orm.delete(schemas.subscribe);
  },

  // Retrieves a single record by its ID
  async get(orm: IOrm, schemas: ISchemas, id: string) {
    const [res] = await orm.select().from(schemas.subscribe).where(eq(schemas.subscribe.id, id));
    return res;
  },

  // Retrieves records matching specified fields with optional pagination
  async getByField(
    orm: IOrm,
    schemas: ISchemas,
    condition: Partial<{ [K in keyof IModels['subscribe']]: any } & { page: number; pageSize: number }> = {},
  ) {
    const { page, pageSize, ...filterFields } = condition;
    const conds = Object.entries(filterFields).map(([k, v]) =>
      Array.isArray(v) ? inArray(schemas.subscribe[k], v) : eq(schemas.subscribe[k], v),
    );

    let query = orm
      .select()
      .from(schemas.subscribe)
      .where(conds.length ? and(...conds) : sql`true`) as any;
    if (page && pageSize) {
      query = query.limit(pageSize).offset((page - 1) * pageSize);
    }

    const res = await query;
    return res;
  },

  // Adds a new record and returns the inserted row
  async add(orm: IOrm, schemas: ISchemas, doc: IModels['subscribe']) {
    return await orm.insert(schemas.subscribe).values(doc).returning();
  },

  // 按 siteSource + videoId 幂等添加订阅（已存在则原样返回，唯一索引兜底）
  async addUnique(orm: IOrm, schemas: ISchemas, doc: Partial<IModels['subscribe']>) {
    return orm
      .insert(schemas.subscribe)
      .values(doc as IModels['subscribe'])
      .onConflictDoNothing({ target: [schemas.subscribe.siteSource, schemas.subscribe.videoId] })
      .returning();
  },

  // Removes records by ID
  async remove(orm: IOrm, schemas: ISchemas, ids: Array<string>) {
    return await orm.delete(schemas.subscribe).where(inArray(schemas.subscribe.id, ids));
  },

  // 按 siteSource + videoId 取消订阅
  async removeByVideo(orm: IOrm, schemas: ISchemas, siteSource: string, videoId: string) {
    return orm
      .delete(schemas.subscribe)
      .where(and(eq(schemas.subscribe.siteSource, siteSource), eq(schemas.subscribe.videoId, videoId)));
  },

  // Retrieves a paginated list of records with optional keyword search
  async page(orm: IOrm, schemas: ISchemas, page: number = 1, pageSize: number = 20, kw?: string) {
    const conditions: SQLWrapper[] = [];
    if (kw) {
      conditions.push(like(schemas.subscribe.videoName, `%${kw}%`));
    }

    const dataBaseQuery = orm.select().from(schemas.subscribe);
    const dataConditionQuery = conditions.length > 0 ? dataBaseQuery.where(and(...conditions)) : dataBaseQuery;
    const dataQuery = dataConditionQuery
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .orderBy(desc(schemas.subscribe.updatedAt));
    const list = await dataQuery;

    const countBaseQuery = orm.select({ count: count() }).from(schemas.subscribe);
    const countConditionQuery = conditions.length > 0 ? countBaseQuery.where(and(...conditions)) : countBaseQuery;
    const countQuery = await countConditionQuery;
    const total = countQuery[0]?.count || 0;

    return { list, total };
  },
};
