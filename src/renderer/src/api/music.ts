import { apiRequest as request } from '@/utils/request';

/** 拉取音乐源列表（内置 + 自定义） */
export function fetchMusicSources() {
  return request.request({
    url: '/v1/music/source',
    method: 'get',
  });
}

/** 源健康检测：source 缺省检测全部已启用源；auto=true 时无效源自动停用 */
export function checkMusicSource(source?: string, auto = true) {
  return request.request({
    url: '/v1/music/source/check',
    method: 'get',
    params: { source, auto: auto ? '1' : '0' },
  });
}

/** MusicFree 订阅导入（yuanli.json / musicfree.json） */
export function importMusicSubscription(url: string) {
  return request.request({
    url: '/v1/music/subscription',
    method: 'post',
    data: { url },
  });
}

/** 自定义歌单（收藏）列表 */
export function fetchMusicPlaylists() {
  return request.request({
    url: '/v1/music/playlist',
    method: 'get',
  });
}

/** 收藏歌曲到歌单（id 缺省默认收藏；source:id 去重，重复返回 added=false） */
export function addMusicPlaylistSong(doc: { id?: string; song: Record<string, unknown> }) {
  return request.request({
    url: '/v1/music/playlist/songs',
    method: 'post',
    data: doc,
  });
}

/** 从歌单移除歌曲（keys=歌曲键 source:id 数组） */
export function removeMusicPlaylistSongs(doc: { id?: string; keys: string[] }) {
  return request.request({
    url: '/v1/music/playlist/songs',
    method: 'delete',
    data: doc,
  });
}

/** 新建自定义歌单（重名返回 code -1） */
export function createMusicPlaylist(name: string) {
  return request.request({
    url: '/v1/music/playlist',
    method: 'post',
    data: { name },
  });
}

/** 删除自定义歌单（默认收藏不可删） */
export function deleteMusicPlaylist(id: string) {
  return request.request({
    url: '/v1/music/playlist',
    method: 'delete',
    data: { id },
  });
}

/** KTV 下载：把歌曲音频下载到 KTV 曲库目录 */
export function downloadMusicToKtv(doc: { source: string; id: string; filename: string }) {
  return request.request({
    url: '/v1/music/ktv/download',
    method: 'post',
    data: doc,
  });
}

/** 平台榜单歌曲（主界面歌单数据源；当前 kw: 16热歌/17新歌/93飙升） */
export function fetchMusicBang(doc: { source?: string; bang: string; pageSize?: number }) {
  return request.request({
    url: '/v1/music/bang',
    method: 'get',
    params: doc,
  });
}

/** 在线搜索（source 缺省自动轮询已接入源） */
export function fetchMusicSearch(params: { keyword: string; source?: string; pageNum?: number; pageSize?: number }) {
  return request.request({
    url: '/v1/music/search',
    method: 'get',
    params,
  });
}

/** 取播放地址 */
export function fetchMusicSongUrl(doc: { source: string; id: string; quality?: string }) {
  return request.request({
    url: '/v1/music/songUrl',
    method: 'get',
    params: doc,
  });
}

/** 取歌词（LRC） */
export function fetchMusicLyric(doc: { source: string; id: string }) {
  return request.request({
    url: '/v1/music/lyric',
    method: 'get',
    params: doc,
  });
}

/** 新增自定义聚合源（musicfree 插件 / userApi 脚本 / http 接口） */
export function addMusicSource(doc: {
  name: string;
  type: 'musicfree' | 'userApi' | 'http';
  api: string;
  ext?: string;
  isActive?: boolean;
}) {
  return request.request({
    url: '/v1/music/source',
    method: 'post',
    data: doc,
  });
}

/** 更新自定义源（改名/地址/类型/启停），按 id */
export function putMusicSource(
  id: string,
  doc: Partial<{ name: string; type: 'musicfree' | 'userApi' | 'http'; api: string; ext?: string; isActive?: boolean }>,
) {
  return request.request({
    url: `/v1/music/source/${encodeURIComponent(id)}`,
    method: 'put',
    data: doc,
  });
}

/** 删除自定义源（id 缺省清空全部） */
export function deleteMusicSource(id?: string | string[]) {
  return request.request({
    url: '/v1/music/source',
    method: 'delete',
    data: { id: Array.isArray(id) ? id : id ? [id] : undefined },
  });
}
