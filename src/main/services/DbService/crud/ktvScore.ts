import type { IModels, IOrm, ISchemas } from '@shared/types/db';
import type { SQLWrapper } from 'drizzle-orm';
import { and, desc, eq, gte, like, max, sql } from 'drizzle-orm';

export default {
  // Retrieves all records
  async all(orm: IOrm, schemas: ISchemas) {
    return orm.select().from(schemas.ktvScores);
  },

  // 添加一条演唱评分
  async add(orm: IOrm, schemas: ISchemas, doc: IModels['ktvScores']) {
    return orm.insert(schemas.ktvScores).values(doc).returning();
  },

  // 同曲 VS：某首歌的历史成绩（按分数降序），可选限演唱者
  async bySong(orm: IOrm, schemas: ISchemas, songHash: string, singer?: string) {
    const conds = singer
      ? and(eq(schemas.ktvScores.songHash, songHash), eq(schemas.ktvScores.singer, singer))
      : eq(schemas.ktvScores.songHash, songHash);
    return orm.select().from(schemas.ktvScores).where(conds).orderBy(desc(schemas.ktvScores.score));
  },

  // 排行榜：createdAt 起始（0 = 不限）+ 关键词（歌名/演唱者模糊），按分数降序
  async rank(orm: IOrm, schemas: ISchemas, since: number = 0, kw?: string, limit: number = 50) {
    const conds: SQLWrapper[] = [];
    if (since > 0) conds.push(gte(schemas.ktvScores.createdAt, since));
    if (kw) conds.push(like(schemas.ktvScores.songTitle, `%${kw}%`));

    return orm
      .select()
      .from(schemas.ktvScores)
      .where(conds.length ? and(...conds) : sql`true`)
      .orderBy(desc(schemas.ktvScores.score), desc(schemas.ktvScores.createdAt))
      .limit(limit);
  },

  // 每首歌历史最高分（VS 对比基准）
  async bestOfSong(orm: IOrm, schemas: ISchemas, songHash: string) {
    const [res] = await orm
      .select({ best: max(schemas.ktvScores.score) })
      .from(schemas.ktvScores)
      .where(eq(schemas.ktvScores.songHash, songHash));
    return res?.best ?? 0;
  },
};
