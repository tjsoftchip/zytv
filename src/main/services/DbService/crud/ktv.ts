import type { IModels, IOrm, ISchemas } from '@shared/types/db';
import type { SQLWrapper } from 'drizzle-orm';
import { and, count, desc, eq, inArray, like, notInArray, or } from 'drizzle-orm';

export default {
  // Retrieves all records
  async all(orm: IOrm, schemas: ISchemas) {
    return orm.select().from(schemas.ktvSongs);
  },

  // Adds a new record and returns the inserted row
  async add(orm: IOrm, schemas: ISchemas, doc: IModels['ktvSongs']) {
    return await orm.insert(schemas.ktvSongs).values(doc).returning();
  },

  // Retrieves a single record by its hash id
  async get(orm: IOrm, schemas: ISchemas, id: string) {
    const [res] = await orm.select().from(schemas.ktvSongs).where(eq(schemas.ktvSongs.id, id));
    return res;
  },

  // Retrieves a single record by absolute path (scan upsert key)
  async getByPath(orm: IOrm, schemas: ISchemas, path: string) {
    const [res] = await orm.select().from(schemas.ktvSongs).where(eq(schemas.ktvSongs.path, path));
    return res;
  },

  // Upsert by path: insert or update metadata-only fields (keeps analysis state)
  // createdAt/updatedAt 由数据库默认值填充，扫描端无需传入
  async upsertByPath(orm: IOrm, schemas: ISchemas, doc: Omit<IModels['ktvSongs'], 'createdAt' | 'updatedAt'>) {
    await orm
      .insert(schemas.ktvSongs)
      .values(doc)
      .onConflictDoUpdate({
        target: schemas.ktvSongs.path,
        set: {
          title: doc.title,
          artist: doc.artist,
          album: doc.album,
          durationSecs: doc.durationSecs,
          size: doc.size,
          mtime: doc.mtime,
          hasVideo: doc.hasVideo,
          audioTrackCount: doc.audioTrackCount,
          subtitleTrackCount: doc.subtitleTrackCount,
        },
      });
    return await this.getByPath(orm, schemas, doc.path);
  },

  // Updates records by id and returns the updated rows
  async update(orm: IOrm, schemas: ISchemas, ids: Array<string>, doc: Partial<IModels['ktvSongs']>) {
    return await orm.update(schemas.ktvSongs).set(doc).where(inArray(schemas.ktvSongs.id, ids)).returning();
  },

  // Deletes all records
  async clear(orm: IOrm, schemas: ISchemas) {
    return await orm.delete(schemas.ktvSongs);
  },

  // Removes records by id
  async remove(orm: IOrm, schemas: ISchemas, ids: Array<string>) {
    return await orm.delete(schemas.ktvSongs).where(inArray(schemas.ktvSongs.id, ids));
  },

  // Removes records under a scanned directory whose path is NOT in the keep list.
  // dir 限定范围，避免误删其他目录（如多个媒体目录各自扫描）下的歌曲。
  async removeStale(orm: IOrm, schemas: ISchemas, dir: string, keepPaths: string[]) {
    const sep = dir.includes('\\') ? '\\' : '/';
    const scope = like(schemas.ktvSongs.path, `${dir.replace(/[\\/]+$/, '')}${sep}%`);
    if (keepPaths.length === 0) return await orm.delete(schemas.ktvSongs).where(scope);
    return await orm.delete(schemas.ktvSongs).where(and(scope, notInArray(schemas.ktvSongs.path, keepPaths)));
  },

  // Retrieves a paginated list of records with optional keyword search
  async page(orm: IOrm, schemas: ISchemas, page: number = 1, pageSize: number = 20, kw?: string, analyzed?: boolean) {
    const conditions: SQLWrapper[] = [];
    if (kw) {
      const kwCond = or(like(schemas.ktvSongs.title, `%${kw}%`), like(schemas.ktvSongs.artist, `%${kw}%`));
      if (kwCond) conditions.push(kwCond);
    }
    if (typeof analyzed === 'boolean') {
      conditions.push(eq(schemas.ktvSongs.isAnalyzed, analyzed));
    }

    const dataBaseQuery = orm.select().from(schemas.ktvSongs);
    const dataConditionQuery = conditions.length > 0 ? dataBaseQuery.where(and(...conditions)) : dataBaseQuery;
    const dataQuery = dataConditionQuery
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .orderBy(desc(schemas.ktvSongs.updatedAt));
    const list = await dataQuery;

    const countBaseQuery = orm.select({ count: count() }).from(schemas.ktvSongs);
    const countConditionQuery = conditions.length > 0 ? countBaseQuery.where(and(...conditions)) : countBaseQuery;
    const countQuery = await countConditionQuery;
    const total = countQuery[0]?.count || 0;

    return { list, total };
  },
};
