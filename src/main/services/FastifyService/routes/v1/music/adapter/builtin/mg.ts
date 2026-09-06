/**
 * 咪咕 mg 内置搜索源（TS 行为移植自 lx-music-desktop musicSdk/mg，Apache-2.0）。
 *
 * 搜索：jadeite.migu.cn /music_search/v3/search/searchAll，需 md5 签名 headers
 * （deviceId + signatureMd5 常量，公式与 lx 一致，已实测 HTTP 200/code 000000）。
 * 取流：lx 不内置 mg 取流（官方接口需版权 token），播放走 MusicFree/lx userApi 引擎。
 */
import { createHash } from 'node:crypto';

import type {
  IMusicLyric,
  IMusicSearchPage,
  IMusicSong,
  IMusicSongUrl,
  IMusicSourceAdapter,
} from '@shared/types/music';

const DEVICE_ID = '963B7AA0D21511ED807EE5846EC87D20';
const SIGNATURE_MD5 = '6cdc72a439cef99a3418d2a78aa28c73';
const APP_SECRET = 'yyapp2d16148780a1dcc7408e06336b98cfd50';
const MOBILE_UA =
  'Mozilla/5.0 (Linux; U; Android 11.0.0; zh-cn; MI 11 Build/OPR1.170623.032) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30';
const SEARCH_TIMEOUT = 20_000;

function toMd5(text: string): string {
  return createHash('md5').update(text, 'utf8').digest('hex');
}

function formatPlayTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface IMgSearchItem {
  songId?: string;
  copyrightId?: string;
  name?: string;
  singer?: string;
  artists?: Array<{ name?: string }>;
  album?: string;
  duration?: number;
}

async function mgSearch(keyword: string, page: number, pageSize: number): Promise<IMusicSearchPage> {
  const time = Date.now().toString();
  const sign = toMd5(`${keyword}${SIGNATURE_MD5}${APP_SECRET}${DEVICE_ID}${time}`);
  const url =
    'https://jadeite.migu.cn/music_search/v3/search/searchAll' +
    '?isCorrect=0&isCopyright=1' +
    '&searchSwitch=%7B%22song%22%3A1%2C%22album%22%3A0%2C%22singer%22%3A0%2C%22tagSong%22%3A1%2C%22mvSong%22%3A0%2C%22bestShow%22%3A1%2C%22songlist%22%3A0%2C%22lyricSong%22%3A0%7D' +
    `&pageSize=${pageSize}&text=${encodeURIComponent(keyword)}&pageNo=${page}&sort=0&sid=USS`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT);
  let data: any;
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: {
        uiVersion: 'A_music_3.6.1',
        deviceId: DEVICE_ID,
        timestamp: time,
        sign,
        channel: '0146921',
        'User-Agent': MOBILE_UA,
      },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    data = (await resp.json()) as any;
  } finally {
    clearTimeout(timer);
  }
  if (data?.code !== '000000') throw new Error(`咪咕搜索失败: ${data?.info ?? JSON.stringify(data).slice(0, 80)}`);
  const resultList: unknown[][] = data?.songResultData?.resultList ?? [];
  const total = Number.parseInt(String(data?.songResultData?.totalCount ?? 0), 10) || 0;
  const seen = new Set<string>();
  const list: IMusicSong[] = [];
  for (const group of resultList) {
    for (const raw of Array.isArray(group) ? group : []) {
      const item = raw as IMgSearchItem;
      const id = item.songId;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const duration = Number(item.duration ?? 0);
      list.push({
        id,
        name: item.name ?? '',
        singer: Array.isArray(item.artists)
          ? item.artists
              .map((s) => s?.name ?? '')
              .filter(Boolean)
              .join('、')
          : item.singer
            ? String(item.singer)
            : '',
        albumName: item.album || undefined,
        interval: duration > 0 ? formatPlayTime(duration) : undefined,
        source: 'mg',
      });
    }
  }
  return { list, total, page, pageSize };
}

export const mgAdapter: IMusicSourceAdapter = {
  async search(keyword, page, pageSize) {
    return mgSearch(keyword, page, pageSize);
  },
  async getSongUrl(): Promise<IMusicSongUrl> {
    // 与 lx 一致：mg 官方取流需版权 token，播放请切 MusicFree 订阅源或 lx 聚合源
    throw new Error('咪咕内置取流不可用：请切换 MusicFree 订阅源或 lx 聚合源解析播放地址');
  },
  async getLyric(): Promise<IMusicLyric> {
    return { lyric: '' };
  },
};

/* ================= 咪咕榜单（主界面歌单） ================= */

/** mg 榜单歌曲（公开 app.c.nf.migu.cn 接口）：body.columnInfo.contents[].objectInfo */
export async function mgBangSongs(columnId: string, pageSize = 20): Promise<IMusicSearchPage> {
  const url = `https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/querycontentbyId.do?columnId=${encodeURIComponent(columnId)}&needAll=0`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT);
  let data: any;
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': MOBILE_UA, Referer: 'https://app.c.nf.migu.cn/' },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    data = (await resp.json()) as any;
  } finally {
    clearTimeout(timer);
  }
  if (data?.code !== '000000') throw new Error(`咪咕榜单失败: ${data?.info ?? String(data?.code)}`);
  const contents: Array<{ objectInfo?: Record<string, any> }> = Array.isArray(data?.columnInfo?.contents)
    ? data.columnInfo.contents
    : [];
  const seen = new Set<string>();
  const list: IMusicSong[] = [];
  for (const { objectInfo: item } of contents) {
    if (!item) continue;
    const id = String(item.songId ?? item.copyrightId ?? '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    // singerList 不存在，实际字段：singer（字符串）或 artists（数组）
    const singers = Array.isArray(item.artists)
      ? item.artists.map((s: Record<string, any>) => s?.name ?? '').filter(Boolean)
      : item.singer
        ? String(item.singer).split('、').filter(Boolean)
        : [];
    const duration = Number(item.length ?? item.duration ?? 0);
    list.push({
      id,
      name: String(item.songName ?? item.name ?? ''),
      singer: singers.join('、'),
      albumName: item.album ? String(item.album) : undefined,
      interval: duration > 0 ? formatPlayTime(Math.floor(duration / 1000)) : undefined,
      source: 'mg',
    });
  }
  return { list: list.slice(0, pageSize), total: list.length, page: 1, pageSize };
}
