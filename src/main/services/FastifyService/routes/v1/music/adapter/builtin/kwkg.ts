/**
 * 内置在线音乐源（TS 行为移植自 lx-music-desktop，Apache-2.0，仅参考其公开接口行为）。
 *
 * 能力边界（与 lx 一致）：lx 各平台 SDK 目录本身不含 musicUrl 模块——播放 URL
 * 在 lx 中由 userApi/聚合源提供；内置源职责 = 搜索 + 元数据。本文件实现：
 * - kw：搜索（search.kuwo.cn/r.s 公开接口）+ getSongUrl（antiserver 直链，已实证可用）
 * - kg：搜索（songsearch.kugou.com/song_search_v2 公开接口，已实证可用）；
 *   取流官方接口需复杂参数（getdata err_code 20010），返回可读错误提示走 MusicFree/userApi 源
 */
import type {
  IMusicLyric,
  IMusicSearchPage,
  IMusicSong,
  IMusicSongUrl,
  IMusicSourceAdapter,
  MusicQuality,
} from '@shared/types/music';

const SEARCH_TIMEOUT = 20_000;

/** fetch 封装：返回 JSON（若文本非 JSON 抛可读错误） */
async function fetchJson(url: string): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const text = await resp.text();
    try {
      return JSON.parse(text) as any;
    } catch {
      throw new Error(`非 JSON 响应（可能接口已变更/需凭证）: ${text.slice(0, 80)}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** mm:ss 格式化（与 lx formatPlayTime 一致） */
function formatPlayTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/* ================= 酷我 kw ================= */

/** kw 搜索：URL 与解析行为参照 lx musicSdk/kw/musicSearch.js */
async function kwSearch(keyword: string, page: number, pageSize: number): Promise<IMusicSearchPage> {
  const url =
    `http://search.kuwo.cn/r.s?client=kt&all=${encodeURIComponent(keyword)}&pn=${page - 1}&rn=${pageSize}` +
    `&uid=794762570&ver=kwplayer_ar_9.2.2.1&vipver=1&show_copyright_off=1&newver=1&ft=music&cluster=0` +
    `&strategy=2012&encoding=utf8&rformat=json&vermerge=1&mobi=1&issubtitle=1`;
  const data = await fetchJson(url);
  const rawList = Array.isArray(data?.abslist) ? data.abslist : [];
  const list: IMusicSong[] = rawList
    .map((info: Record<string, any>) => {
      const rid = String(info.MUSICRID ?? '');
      const songId = rid.replace(/^MUSIC_/, '');
      if (!songId) return null;
      const duration = Number.parseInt(String(info.DURATION ?? '0'), 10);
      return {
        id: songId,
        name: String(info.SONGNAME ?? info.NAME ?? '').replace(/&/g, '、'),
        singer: String(info.ARTIST ?? '').replace(/&/g, '、'),
        albumName: info.ALBUM ? String(info.ALBUM) : undefined,
        interval: duration > 0 ? formatPlayTime(duration) : undefined,
        source: 'kw',
      };
    })
    .filter((s: IMusicSong | null): s is IMusicSong => !!s);
  const total = Number.parseInt(String(data?.TOTAL ?? list.length), 10) || list.length;
  return { list, total, page, pageSize };
}

/**
 * kw 直链：antiserver convert_url（无需登录，已实证 HTTP 200 返回 mp3 URL）。
 * 注意：当前 kw 对无凭证请求普遍返回约 181KB 的受限提示音频（"只能在酷我音乐中播放"，128kbps 单声道），
 * lx-music 同样存在——无法绕过源站风控。这里探测 content-length，明显偏小（<500KB）判为受限并抛可读错误，
 * 由上层（stream/换源）引导用户到其他源代替。
 */
async function kwGetSongUrl(song: IMusicSong): Promise<IMusicSongUrl> {
  const url = `http://antiserver.kuwo.cn/anti.s?type=convert_url&rid=MUSIC_${song.id}&format=mp3&response=url`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const text = (await resp.text()).trim();
    if (!/^https?:/.test(text)) throw new Error(`未获取到直链: ${text.slice(0, 80)}`);
    // 探测直链大小：独立 AbortController（短超时 5s），避免主请求耗时影响探测
    const probeCtrl = new AbortController();
    const probeTimer = setTimeout(() => probeCtrl.abort(), 5_000);
    let len = 0;
    try {
      const probe = await fetch(text, { method: 'GET', signal: probeCtrl.signal });
      len = Number.parseInt(String(probe.headers.get('content-length') ?? '0'), 10);
      probe.body?.cancel();
    } finally {
      clearTimeout(probeTimer);
    }
    if (len > 0 && len < 500_000) {
      throw new Error('KW_RESTRICTED: 当前音乐只能在酷我音乐中播放（版权受限），请换其他源');
    }
    return { url: text, quality: '128k' };
  } finally {
    clearTimeout(timer);
  }
}

/* ================= 酷我榜单（主界面歌单） ================= */

/** 榜单歌曲（kw 公开榜单接口，已实证可用）：musiclist 直接可播（antiserver 直链按 MUSIC_id） */
export async function kwBangSongs(bangId: string, pageSize = 20): Promise<IMusicSearchPage> {
  const url =
    `http://kbangserver.kuwo.cn/ksong.s?from=pc&fmt=json&pn=0&rn=${pageSize}&type=bang&data=content` +
    `&id=${encodeURIComponent(bangId)}&show_copyright_off=0&pcmp4=1&isbang=1`;
  const data = await fetchJson(url);
  const rawList = Array.isArray(data?.musiclist) ? data.musiclist : [];
  const list: IMusicSong[] = rawList
    .map((item: Record<string, any>) => {
      const id = String(item.id ?? '');
      if (!id) return null;
      return {
        id,
        name: String(item.name ?? ''),
        singer: String(item.artist ?? item.artistname ?? ''),
        albumName: item.album ? String(item.album) : undefined,
        source: 'kw',
      };
    })
    .filter((s: IMusicSong | null): s is IMusicSong => !!s);
  return { list, total: list.length, page: 1, pageSize };
}

export const kwAdapter: IMusicSourceAdapter = {
  async search(keyword, page, pageSize) {
    return kwSearch(keyword, page, pageSize);
  },
  async getSongUrl(song: IMusicSong, _quality: MusicQuality): Promise<IMusicSongUrl> {
    return kwGetSongUrl(song);
  },
  async getLyric(): Promise<IMusicLyric> {
    // kw 歌词接口不稳定，交由 MusicFree/userApi 引擎补充
    return { lyric: '' };
  },
};

/* ================= 酷狗榜单（主界面歌单） ================= */

/** kg 榜单歌曲（公开 mobilecdnbj 接口，已实证可用）：body.data.info 数组 */
export async function kgBangSongs(bangId: string, pageSize = 20): Promise<IMusicSearchPage> {
  const url = `http://mobilecdnbj.kugou.com/api/v3/rank/song?version=9108&ranktype=1&plat=0&pagesize=${pageSize}&area_code=1&page=1&rankid=${encodeURIComponent(bangId)}&with_res_tag=0&show_portrait_mv=1`;
  const data = await fetchJson(url);
  const rawList = Array.isArray(data?.data?.info) ? data.data.info : [];
  const list: IMusicSong[] = rawList
    .map((item: Record<string, any>) => {
      const id = String(item.hash ?? item.audio_id ?? '');
      if (!id) return null;
      const duration = Number(item.duration ?? 0);
      const singer = Array.isArray(item.authors)
        ? item.authors
            .map((a: Record<string, any>) => a.author_name ?? '')
            .filter(Boolean)
            .join('、')
        : String(item.author_name ?? '');
      return {
        id,
        name: String(item.songname ?? item.filename ?? '')
          .replace(/、/g, ' ')
          .split(' - ')[0],
        singer,
        albumName: item.remark ? String(item.remark) : undefined,
        interval: duration > 0 ? formatPlayTime(duration) : undefined,
        source: 'kg',
      };
    })
    .filter((s: IMusicSong | null): s is IMusicSong => !!s);
  return { list, total: list.length, page: 1, pageSize };
}

/* ================= 酷狗 kg ================= */

/** kg 搜索：URL 与解析行为参照 lx musicSdk/kg/musicSearch.js */
async function kgSearch(keyword: string, page: number, pageSize: number): Promise<IMusicSearchPage> {
  const url =
    `https://songsearch.kugou.com/song_search_v2?keyword=${encodeURIComponent(keyword)}&page=${page}` +
    `&pagesize=${pageSize}&userid=0&clientver=&platform=WebFilter&filter=2&iscorrection=1&privilege_filter=0&area_code=1`;
  const data = await fetchJson(url);
  const rawList = Array.isArray(data?.data?.lists) ? data.data.lists : [];
  const seen = new Set<string>();
  const list: IMusicSong[] = [];
  for (const info of rawList) {
    const push = (item: Record<string, any>): void => {
      const key = `${item.Audioid ?? ''}_${item.FileHash ?? ''}`;
      if (!key || seen.has(key)) return;
      seen.add(key);
      const duration = Number.parseInt(String(item.Duration ?? '0'), 10);
      list.push({
        id: String(item.Audioid ?? item.FileHash ?? ''),
        name: String(item.SongName ?? item.FileName ?? ''),
        singer: Array.isArray(item.Singers)
          ? item.Singers.map((s: any) => s?.name ?? '')
              .filter(Boolean)
              .join('、')
          : String(item.SingerName ?? ''),
        albumName: item.AlbumName ? String(item.AlbumName) : undefined,
        interval: duration > 0 ? formatPlayTime(duration) : undefined,
        hash: item.FileHash ? String(item.FileHash) : undefined,
        source: 'kg',
      });
    };
    push(info);
    for (const child of info?.Grp ?? []) push(child);
  }
  const total = Number.parseInt(String(data?.data?.total ?? list.length), 10) || list.length;
  return { list, total, page, pageSize };
}

export const kgAdapter: IMusicSourceAdapter = {
  async search(keyword, page, pageSize) {
    return kgSearch(keyword, page, pageSize);
  },
  async getSongUrl(): Promise<IMusicSongUrl> {
    // kg 官方取流需复杂签名参数（实证 err_code 20010）；lx 亦不内置 kg 取流，
    // 播放请切换 MusicFree 订阅源（如 yuanli 的酷狗插件）或 lx userApi 聚合源
    throw new Error('酷狗内置取流接口不可用：请切换到 MusicFree 订阅源或 lx 聚合源解析播放地址');
  },
  async getLyric(): Promise<IMusicLyric> {
    return { lyric: '' };
  },
};
