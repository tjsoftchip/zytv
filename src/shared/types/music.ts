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
