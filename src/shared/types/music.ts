/**
 * musicSource —— 在线音乐源统一类型（移植自 lx-music-desktop 的协议语义，非整仓引入）。
 *
 * 设计背景：zytv 本地 KTV 走"扫描入库 + 分析"链路；在线音乐则走
 * "search → 取播放 URL → 即时取流"模型（音频聚合源 ≠ 视频 CMS）。
 * 本文件定义各平台源（kw/kg/tx/wy/mg…）适配器需遵循的统一数据契约，
 * 与 renderer 侧具体播放/渲染层解耦，全部经 Fastify `/v1/music/*` 出口访问。
 */

/** 内置平台源 id（镜像 lx-music-desktop sources 列表） */
export const MUSIC_SOURCE = {
  KW: 'kw', // 酷我音乐
  KG: 'kg', // 酷狗音乐
  TX: 'tx', // QQ 音乐
  WY: 'wy', // 网易云音乐
  MG: 'mg', // 咪咕音乐
  XM: 'xm', // 虾米音乐
} as const;

export type MusicSourceId = (typeof MUSIC_SOURCE)[keyof typeof MUSIC_SOURCE];

/** 音质档位（lx musicSdk api-source-info 的 supportQualitys 子集） */
export type MusicQuality = '128k' | '320k' | 'flac' | 'wav';

/** 单条在线歌曲（搜索结果 / 歌单内曲目通用） */
export interface IMusicSong {
  /** 平台内歌曲 id（URL/歌词接口回传用） */
  id: string;
  /** 歌曲名 */
  name: string;
  /** 艺术家（多歌手以顿号/& 分隔） */
  singer: string;
  /** 专辑名 */
  albumName?: string;
  /** 时长（mm:ss 或 null） */
  interval?: string | null;
  /** 源 id */
  source: MusicSourceId | string;
  /** 歌曲封面 */
  picUrl?: string;
  /** 平台取流主键（如酷狗 FileHash；songmid 语义直接复用 id——内置源 id 即平台 songmid） */
  hash?: string;
  /** 可用音质列表 */
  qualitys?: MusicQuality[];
}

/** 搜索分页返回 */
export interface IMusicSearchPage {
  /** 搜索结果列表 */
  list: IMusicSong[];
  /** 总数（部分源可能为 -1/0 表示未知） */
  total: number;
  page: number;
  pageSize: number;
}

/** 播放地址 */
export interface IMusicSongUrl {
  /** 可直接播放的 http(s) 地址（可能带防盗链/时效） */
  url: string;
  quality: MusicQuality;
  /** 取流所需请求头（防盗链 Referer/UA/Cookie 等；空则不要求） */
  headers?: Record<string, string>;
}

/** 歌词（LRC 纯文本；tlyric 为翻译，可选） */
export interface IMusicLyric {
  lyric: string;
  tlyric?: string | null;
  rlyric?: string | null;
}

/** 平台源静态元信息（源管理/设置页展示） */
export interface IMusicSourceMeta {
  id: MusicSourceId | string;
  name: string;
  /** 是否可用（内置源可能因接口失效被禁用） */
  disabled: boolean;
  /** 各子源支持音质（lx api-source-info 结构） */
  supportQualitys?: Partial<Record<string, MusicQuality[]>>;
}

/**
 * 自定义聚合源配置（用户手动添加，userApi 风格）。
 * 持久化于 tbl_setting 的 musicSource 键（KV 数组），设置页"音乐"分区管理。
 */
export interface IMusicCustomSource {
  /** 源 id（写库时生成，供删除/更新定位） */
  id: string;
  /** 展示名 */
  name: string;
  /**
   * 源类型：
   * - musicfree：MusicFree 插件（自带 search+取流+歌词，闭环源）
   * - userApi：lx userApi 脚本（仅 musicUrl/lyric/pic 解析，无搜索）
   * - http：HTTP 聚合接口（先落配置与启停，执行引擎随后续批次接入）
   */
  type: 'musicfree' | 'userApi' | 'http';
  /** 源地址（musicfree 插件 / userApi 脚本地址或 HTTP 聚合接口 URL） */
  api: string;
  /** 附加 JSON 配置（可空） */
  ext?: string;
  /** 是否启用 */
  isActive: boolean;
  /** 创建时间戳 */
  createdAt: number;
}

/** 统一适配器抽象（各平台源实现此接口并注册到 registry） */
export interface IMusicSourceAdapter {
  /** 初始化（拉取 cookies/临时凭证等；可省略） */
  init?: () => Promise<void>;
  /** 搜索歌曲 */
  search: (keyword: string, page: number, pageSize: number) => Promise<IMusicSearchPage>;
  /** 取播放地址 */
  getSongUrl: (song: IMusicSong, quality: MusicQuality) => Promise<IMusicSongUrl>;
  /** 取歌词（LRC） */
  getLyric: (song: IMusicSong) => Promise<IMusicLyric>;
  /** 取榜单/歌单列表（可选能力，P0 不强制） */
  getSongList?: () => Promise<{ list: IMusicSong[] }>;
}

/** 歌单内歌曲快照（收藏所需源语义字段；key = `${source}:${id}` 去重） */
export interface IMusicPlaylistSong {
  id: string;
  name: string;
  singer: string;
  albumName?: string;
  interval?: string;
  picUrl?: string;
  source: string;
  hash?: string;
}

/** 自定义歌单（用户收藏；内置默认"我的收藏"歌单 id 为 __favorites__） */
export interface IMusicPlaylist {
  id: string;
  name: string;
  songs: IMusicPlaylistSong[];
  createdAt: number;
  updatedAt: number;
}

/** 默认"我的收藏"歌单 id */
export const MUSIC_FAVORITES_ID = '__favorites__' as const;

/** 歌曲在歌单内的去重键 */
export function musicSongKey(song: { source: string; id: string }): string {
  return `${song.source}:${song.id}`;
}
