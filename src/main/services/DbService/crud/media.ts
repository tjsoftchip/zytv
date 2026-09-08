import type { IModels, IOrm, ISchemas } from '@shared/types/db';
import type { SQLWrapper } from 'drizzle-orm';
import { and, asc, count, desc, eq, inArray, like, sql } from 'drizzle-orm';

/** 顶层条目类型（episode 不出现在列表） */
const TOP_KINDS = ['movie', 'tv'] as const;

export default {
  // Retrieves all records
  async all(orm: IOrm, schemas: ISchemas) {
    return orm.select().from(schemas.media);
  },

  // Updates records by ID and returns the updated rows
  async update(orm: IOrm, schemas: ISchemas, ids: Array<string>, doc: IModels['media']) {
    return await orm.update(schemas.media).set(doc).where(inArray(schemas.media.id, ids)).returning();
  },

  // Deletes all records
  async clear(orm: IOrm, schemas: ISchemas) {
    return await orm.delete(schemas.media);
  },

  // Retrieves a single record by its ID
  async get(orm: IOrm, schemas: ISchemas, id: string) {
    const [res] = await orm.select().from(schemas.media).where(eq(schemas.media.id, id));
    return res;
  },

  // Retrieves records matching specified fields with optional pagination
  async getByField(
    orm: IOrm,
    schemas: ISchemas,
    condition: Partial<{ [K in keyof IModels['media']]: any } & { page: number; pageSize: number }> = {},
  ) {
    const { page, pageSize, ...filterFields } = condition;
    const conds = Object.entries(filterFields).map(([k, v]) =>
      Array.isArray(v) ? inArray(schemas.media[k], v) : eq(schemas.media[k], v),
    );

    let query = orm
      .select()
      .from(schemas.media)
      .where(conds.length ? and(...conds) : sql`true`) as any;
    if (page && pageSize) {
      query = query.limit(pageSize).offset((page - 1) * pageSize);
    }

    const res = await query;
    return res;
  },

  // Clears the table and inserts new records
  async set(orm: IOrm, schemas: ISchemas, doc: Array<IModels['media']>) {
    await orm.delete(schemas.media);
    return await orm.insert(schemas.media).values(doc);
  },

  // Adds a new record and returns the inserted row
  async add(orm: IOrm, schemas: ISchemas, doc: IModels['media']) {
    return await orm.insert(schemas.media).values(doc).returning();
  },

  // Removes records by ID
  async remove(orm: IOrm, schemas: ISchemas, ids: Array<string>) {
    return await orm.delete(schemas.media).where(inArray(schemas.media.id, ids));
  },

  // Removes records matching specified fields
  async removeByField(orm: IOrm, schemas: ISchemas, condition: Partial<{ [K in keyof IModels['media']]: any }> = {}) {
    const conds = Object.entries(condition).map(([k, v]) =>
      Array.isArray(v) ? inArray(schemas.media[k], v) : eq(schemas.media[k], v),
    );

    const query = orm.delete(schemas.media).where(conds.length ? and(...conds) : sql`true`);

    const res = await query;
    return res;
  },

  // Retrieves a paginated list of top-level records (movie/tv, excludes episode)
  // with optional keyword search and kind filter; tv rows carry episodeCount.
  async page(
    orm: IOrm,
    schemas: ISchemas,
    page: number = 1,
    pageSize: number = 20,
    kw?: string,
    kind?: string,
    siteId?: string,
  ) {
    const conditions: SQLWrapper[] = [inArray(schemas.media.kind, [...TOP_KINDS])];
    if (kind && (kind === 'movie' || kind === 'tv')) {
      conditions.push(eq(schemas.media.kind, kind));
    }
    if (siteId) {
      // 按源过滤：媒体源 / 影视站点 id（tbl_media.siteId 列，两种来源共用）
      conditions.push(eq(schemas.media.siteId, siteId));
    }
    if (kw) {
      conditions.push(like(schemas.media.name, `%${kw}%`));
    }

    const dataBaseQuery = orm.select().from(schemas.media);
    const dataConditionQuery = dataBaseQuery.where(and(...conditions));
    const list = await dataConditionQuery
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .orderBy(desc(schemas.media.createdAt));

    // tv 行附带集数（供前端角标/筛选展示）
    const tvIds = list.filter((row) => row.kind === 'tv').map((row) => row.id);
    let countMap: Record<string, number> = {};
    if (tvIds.length > 0) {
      const grouped = await orm
        .select({ parentId: schemas.media.parentId, total: count() })
        .from(schemas.media)
        .where(and(eq(schemas.media.kind, 'episode'), inArray(schemas.media.parentId, tvIds)))
        .groupBy(schemas.media.parentId);
      countMap = Object.fromEntries(grouped.map((g) => [g.parentId, g.total]));
    }
    const rows = list.map((row) => ({ ...row, episodeCount: countMap[row.id] ?? 0 }));

    const countBaseQuery = orm.select({ count: count() }).from(schemas.media);
    const countConditionQuery = countBaseQuery.where(and(...conditions));
    const countQuery = await countConditionQuery;
    const total = countQuery[0]?.count || 0;

    return { list: rows, total };
  },

  // 查询某 tv 节目下的集列表（按 epIndex 升序）
  async episodesOf(orm: IOrm, schemas: ISchemas, parentId: string) {
    const list = await orm
      .select()
      .from(schemas.media)
      .where(and(eq(schemas.media.kind, 'episode'), eq(schemas.media.parentId, parentId)))
      .orderBy(asc(schemas.media.epIndex), asc(schemas.media.path));
    return list;
  },

  // 按 id 批量取顶层条目（movie/tv），供详情/播放前校验
  async getTopLevelByIds(orm: IOrm, schemas: ISchemas, ids: Array<string>) {
    if (ids.length === 0) return [];
    const list = await orm
      .select()
      .from(schemas.media)
      .where(and(inArray(schemas.media.id, ids), inArray(schemas.media.kind, [...TOP_KINDS])));
    return list;
  },
};
