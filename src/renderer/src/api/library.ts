import { apiRequest as request } from '@/utils/request';

/**
 * 本地影视库 /v1/library（M1，服务端见 FastifyService/routes/v1/library）。
 * 媒体源 = 持久化的可扫描目录（tbl_setting mediaSources）；媒体条目存 tbl_media（与 /v1/film/media 同表）。
 */

/** 媒体源列表（GET /v1/library/source） */
export function fetchLibrarySources() {
  return request.request({
    url: `/v1/library/source`,
    method: 'get',
  });
}

/** 新增媒体源（POST /v1/library/source），doc: { name, type, path, isActive? } */
export function addLibrarySource(doc) {
  return request.request({
    url: `/v1/library/source`,
    method: 'post',
    data: doc,
  });
}

/** 更新媒体源（PUT /v1/library/source/:id），doc: 部分字段 { name?, type?, path?, isActive? } */
export function putLibrarySource(id, doc) {
  return request.request({
    url: `/v1/library/source/${id}`,
    method: 'put',
    data: doc,
  });
}

/** 删除媒体源（DELETE /v1/library/source）；ids 为空数组 = 清空全部 */
export function delLibrarySources(ids: string[] = []) {
  return request.request({
    url: `/v1/library/source`,
    method: 'delete',
    data: { id: ids },
  });
}

/** 按媒体源扫描入库（POST /v1/library/scan），force=true 强制重刮削（忽略 nfo 缓存） */
export function scanLibrarySource(sourceId, force = false) {
  return request.request({
    url: `/v1/library/scan`,
    method: 'post',
    data: { sourceId, force },
  });
}

/** 媒体库分页（GET /v1/library/page）：doc: { pageNum, pageSize, kw?, kind? }，tv 行带 episodeCount */
export function fetchLibraryPage(doc) {
  return request.request({
    url: `/v1/library/page`,
    method: 'get',
    params: doc,
  });
}

/** 媒体详情（GET /v1/library/:id）：tv 条目附带 episodes 集列表 */
export function fetchLibraryDetail(id) {
  return request.request({
    url: `/v1/library/${id}`,
    method: 'get',
  });
}

/** 单条手动纠错重刮（POST /v1/library/rescrape）：name 提供则覆盖豆瓣检索名 */
export function rescrapeLibraryMedia(id, name = '') {
  return request.request({
    url: `/v1/library/rescrape`,
    method: 'post',
    data: { id, ...(name?.trim() ? { name: name.trim() } : {}) },
  });
}
