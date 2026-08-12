/**
 * TV 播放地址解析：优先直连(cms/play)，直连为空且需解析时降级到解析接口。
 */
import { fetchCmsPlay } from '@/api/film';
import { fetchAnalyzeActive, fetchParse } from '@/api/parse';

export interface ResolvedPlay {
  url: string;
  quality: Array<{ name: string; url: string }>;
  headers: Record<string, string>;
  isParse: boolean;
}

export async function resolvePlayUrl(uuid: string, flag: string, play: string): Promise<ResolvedPlay> {
  const empty: ResolvedPlay = { url: '', quality: [], headers: {}, isParse: false };

  // 直播/解析模式（uuid 为空）：play 本身就是可直接播放的地址
  if (!uuid) {
    return play ? { url: String(play), quality: [], headers: {}, isParse: false } : empty;
  }

  let resp: any;
  try {
    resp = await fetchCmsPlay({ uuid, flag, play });
  } catch {
    return empty;
  }
  if (!resp) return empty;

  const headerRaw = resp.headers ?? {};
  const quality = Array.isArray(resp.quality)
    ? resp.quality.map((item: any) => ({
        name: String(item?.name ?? ''),
        url: String(item?.url ?? ''),
      }))
    : [];

  if (resp.url) {
    return { url: String(resp.url), quality, headers: headerRaw, isParse: false };
  }

  // 直连为空：解析或嗅探决策，降级到解析线路
  const needParse = !!resp.parse || !!resp.jx;
  if (!needParse) return empty;

  try {
    const active = await fetchAnalyzeActive();
    const id = active?.default?.id ?? active?.list?.[0]?.id ?? '';
    if (!id) return empty;
    const parseRes = await fetchParse({ id, url: play });
    const parseUrl = parseRes?.data?.url ?? parseRes?.url ?? '';
    if (!parseUrl) return empty;
    return { url: String(parseUrl), quality, headers: headerRaw, isParse: true };
  } catch {
    return empty;
  }
}

export interface PlaySessionEpisode {
  text: string;
  link: string;
}

export interface PlaySession {
  uuid: string;
  flag: string;
  flagList: string[];
  episodesByFlag: Record<string, PlaySessionEpisode[]>;
  index: number;
  name: string;
  type: 'film' | 'live' | 'parse';
  reverse: boolean;
  vodId?: string;
}

/** 详情 → 播放页数据序列化（跨路由传递） */
export function buildPlayQuery(session: PlaySession): string {
  return encodeURIComponent(JSON.stringify(session));
}

/** 播放页数据反序列化；兼容旧格式（episodes 单线路数组） */
export function parsePlayQuery(raw: string): PlaySession | null {
  try {
    const data = JSON.parse(decodeURIComponent(raw || ''));
    if (!data || typeof data !== 'object') return null;
    if (data.type !== 'film' && data.type !== 'live' && data.type !== 'parse') return null;

    let episodesByFlag = data.episodesByFlag;
    if (!episodesByFlag || typeof episodesByFlag !== 'object') {
      const legacy = Array.isArray(data.episodes) ? data.episodes : [];
      episodesByFlag = { [data.flag || '']: legacy };
    }
    return { ...data, episodesByFlag } as PlaySession;
  } catch {
    return null;
  }
}
