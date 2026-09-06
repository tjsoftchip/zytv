/**
 * 网易 wy 内置搜索源（TS 行为移植自 lx-music-desktop musicSdk/wy，Apache-2.0）。
 *
 * 搜索：eapi 加密（md5 + AES-128-ECB，密钥与公式与 lx 一致）POST interface.music.163.com/eapi/batch，
 * 响应为网易新版批量封装，歌曲位于 resources[i].baseInfo.simpleSongData（已实测可用）。
 * 取流：lx 不内置 wy 取流（官方需登录 cookie/token），播放走 MusicFree/lx userApi 引擎。
 */
import { Buffer } from 'node:buffer';
import { createCipheriv, createHash } from 'node:crypto';

import type {
  IMusicLyric,
  IMusicSearchPage,
  IMusicSong,
  IMusicSongUrl,
  IMusicSourceAdapter,
} from '@shared/types/music';

const EAPI_KEY = 'e82ckenh8dichen8';
const SEARCH_URL = '/api/search/song/list/page';
const BATCH_URL = 'http://interface.music.163.com/eapi/batch';
const PC_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36';
const SEARCH_TIMEOUT = 20_000;

function aesEcbEncrypt(buffer: Buffer): Buffer {
  const cipher = createCipheriv('aes-128-ecb', Buffer.from(EAPI_KEY), null);
  return Buffer.concat([cipher.update(buffer), cipher.final()]);
}

/** eapi 加密：hex 大写参数串（与 lx wy/utils/crypto.js 一致） */
function eapiEncrypt(url: string, object: unknown): string {
  const text = typeof object === 'object' ? JSON.stringify(object) : String(object);
  const digest = createHash('md5').update(`nobody${url}use${text}md5forencrypt`).digest('hex');
  const raw = `${url}-36cd479b6b5-${text}-36cd479b6b5-${digest}`;
  return aesEcbEncrypt(Buffer.from(raw)).toString('hex').toUpperCase();
}

function formatPlayTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

async function wySearch(keyword: string, page: number, pageSize: number): Promise<IMusicSearchPage> {
  const params = eapiEncrypt(SEARCH_URL, {
    keyword,
    needCorrect: '1',
    channel: 'typing',
    offset: pageSize * (page - 1),
    scene: 'normal',
    total: page === 1,
    limit: pageSize,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT);
  let data: any;
  try {
    const resp = await fetch(BATCH_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': PC_UA,
        origin: 'https://music.163.com',
        referer: 'https://music.163.com',
      },
      body: new URLSearchParams({ params }).toString(),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    data = (await resp.json()) as any;
  } finally {
    clearTimeout(timer);
  }
  if (data?.code !== 200) throw new Error(`网易搜索失败: code=${data?.code}`);
  const resources: Array<{ baseInfo?: { simpleSongData?: Record<string, any> } }> = Array.isArray(data?.data?.resources)
    ? data.data.resources
    : [];
  const list: IMusicSong[] = [];
  for (const res of resources) {
    const item = res?.baseInfo?.simpleSongData;
    if (!item?.id) continue;
    const durationMs = Number(item.dt ?? item.duration ?? 0);
    const singers: Array<{ name?: string }> = Array.isArray(item.ar) ? item.ar : [];
    list.push({
      id: String(item.id),
      name: String(item.name ?? ''),
      singer: singers
        .map((s) => s?.name ?? '')
        .filter(Boolean)
        .join('、'),
      albumName: item.al?.name ? String(item.al.name) : undefined,
      interval: durationMs > 0 ? formatPlayTime(Math.floor(durationMs / 1000)) : undefined,
      source: 'wy',
    });
  }
  return { list, total: list.length, page, pageSize };
}

export const wyAdapter: IMusicSourceAdapter = {
  async search(keyword, page, pageSize) {
    return wySearch(keyword, page, pageSize);
  },
  async getSongUrl(): Promise<IMusicSongUrl> {
    // 与 lx 一致：网易取流需登录 cookie/token，播放请切 MusicFree 订阅源或 lx 聚合源
    throw new Error('网易内置取流不可用：请切换 MusicFree 订阅源或 lx 聚合源解析播放地址');
  },
  async getLyric(): Promise<IMusicLyric> {
    return { lyric: '' };
  },
};

/* ================= 网易榜单（主界面歌单） ================= */

const DETAIL_URL = 'http://interface.music.163.com/eapi/batch';
const PLAYLIST_URL = '/api/v3/playlist/detail';
const SONG_DETAIL_URL = '/api/v3/song/detail';

/** wy 榜单歌曲（weapi 加密 playlist/detail 获取 trackIds，再 batch 取歌曲详情） */
export async function wyBangSongs(bangId: string, pageSize = 30): Promise<IMusicSearchPage> {
  // Step 1: 获取榜单歌单详情（weapi 加密）
  const params = eapiEncrypt(PLAYLIST_URL, { id: bangId, n: 100000, p: 1 });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT);
  let playlistData: any;
  try {
    const resp = await fetch(DETAIL_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': PC_UA,
        origin: 'https://music.163.com',
        referer: 'https://music.163.com',
      },
      body: new URLSearchParams({ params }).toString(),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    playlistData = (await resp.json()) as any;
  } finally {
    clearTimeout(timer);
  }
  if (playlistData?.code !== 200) throw new Error(`网易榜单失败: code=${playlistData?.code}`);
  const trackIds: number[] = Array.isArray(playlistData?.playlist?.trackIds)
    ? playlistData.playlist.trackIds.map((t: { id: number }) => t.id).slice(0, pageSize)
    : [];
  if (!trackIds.length) return { list: [], total: 0, page: 1, pageSize };

  // Step 2: 批量获取歌曲详情（独立 AbortController，避免 step1 超时影响 step2）
  const c = eapiEncrypt(SONG_DETAIL_URL, { c: JSON.stringify(trackIds.map((id) => ({ id: String(id) }))) });
  const controller2 = new AbortController();
  const timer2 = setTimeout(() => controller2.abort(), SEARCH_TIMEOUT);
  let detailData: any;
  try {
    const detailResp = await fetch(DETAIL_URL, {
      method: 'POST',
      signal: controller2.signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': PC_UA,
        origin: 'https://music.163.com',
        referer: 'https://music.163.com',
      },
      body: new URLSearchParams({ params: c }).toString(),
    });
    if (!detailResp.ok) throw new Error(`HTTP ${detailResp.status}`);
    detailData = (await detailResp.json()) as any;
  } finally {
    clearTimeout(timer2);
  }
  const songs: any[] = Array.isArray(detailData?.songs) ? detailData.songs : [];
  const list: IMusicSong[] = songs.map((item: Record<string, any>) => {
    const durationMs = Number(item.dt ?? item.duration ?? 0);
    const singers: Array<{ name?: string }> = Array.isArray(item.ar) ? item.ar : [];
    return {
      id: String(item.id),
      name: String(item.name ?? ''),
      singer: singers
        .map((s) => s?.name ?? '')
        .filter(Boolean)
        .join('、'),
      albumName: item.al?.name ? String(item.al.name) : undefined,
      interval: durationMs > 0 ? formatPlayTime(Math.floor(durationMs / 1000)) : undefined,
      source: 'wy',
    };
  });
  return { list, total: list.length, page: 1, pageSize };
}
