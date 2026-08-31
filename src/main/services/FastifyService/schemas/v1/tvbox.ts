import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';

/** TVBox 网关查询串（兼容 mac cms json v1 惯用参数） */
export const GateQuerySchema = Type.Object({
  /** list=分类+列表（含 class）；videolist/detail=带播放信息的列表；缺省按其余参数推断 */
  ac: Type.Optional(Type.String()),
  /** 分类 id */
  t: Type.Optional(Type.String()),
  /** 页码 */
  pg: Type.Optional(Type.String()),
  /** 搜索关键字 */
  wd: Type.Optional(Type.String()),
  /** 详情 ids，逗号分隔 */
  ids: Type.Optional(Type.String()),
  /** 分类筛选条件（json 字符串） */
  ext: Type.Optional(Type.String()),
});

export type GateQuery = Static<typeof GateQuerySchema>;

export const GateParamsSchema = Type.Object({
  uuid: Type.String({ minLength: 1 }),
});

export type GateParams = Static<typeof GateParamsSchema>;
