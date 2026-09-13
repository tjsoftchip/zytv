/**
 * TV 播放地址解析：对齐桌面端 getDirectPlayUrl 的四层降级策略
 * （直连[含本地代理物化] → parse 中间页 → jx 解析线路 → CDP 嗅探），
 * 逐层可播性校验，全部失败返回空 url。
 */
import { PROXY_API } from '@shared/config/env';
import { isHttp } from '@shared/modules/validate';

import { fetchCmsPlay, fetchCmsProxy } from '@/api/film';
import { fetchAnalyzeActive, fetchParse } from '@/api/parse';
import { setProxy } from '@/api/proxy';
import { cdpSnifferMedia } from '@/api/system';
import { mediaUtils } from '@/components/multi-player';

export interface ResolvedPlay {
  url: string;
  headers: Record<string, string>;
  isParse: boolean;
}

interface CmsPlayResult {
  url?: string;
  parse?: number;
  jx?: number;
  headers?: Record<string, any>;
  script?: {
    runScript?: string;
    initScript?: string;
    customRegex?: string;
    snifferExclude?: string;
  };
}

interface AnalyzeItem {
  id: string;
  flag?: string[];
}

/** 可播性检测：媒体类型可识别才视为可用（与桌面端 checkPlayable 一致） */
const checkPlayable = async (
  url: string,
  headers: Record<string, any>,
): Promise<{ url: string; headers: Record<string, any> } | null> => {
  if (!url) return null;
  const mediaType = await mediaUtils.checkMediaType(url, headers);
  if (mediaType === 'unknown') return null;
  return { url, headers };
};

export async function resolvePlayUrl(uuid: string, flag: string, play: string): Promise<ResolvedPlay> {
  const empty: ResolvedPlay = { url: '', headers: {}, isParse: false };

  // 直播/解析模式（uuid 为空）：play 本身就是可直接播放的地址
  if (!uuid) {
    return play ? { url: String(play), headers: {}, isParse: false } : empty;
  }

  let resp: CmsPlayResult;
  try {
    resp = await fetchCmsPlay({ uuid, flag, play });
  } catch {
    return empty;
  }
  if (!resp) return empty;

  const headerRaw = resp.headers ?? {};
  const script = resp.script ?? {};
  const result = (url: string, headers: Record<string, any>, isParse: boolean): ResolvedPlay => ({
    url,
    headers,
    isParse,
  });

  try {
    // 1/2. 直连与 parse=1 中间页：jx 未接管时先尝试 resp.url 自身可播；
    //     PROXY_API 包装地址需先经 cms/proxy 取回内容并注册到本地代理
    if (resp.url && resp.jx !== 1) {
      const materializeProxy = async (): Promise<void> => {
        const proxyParams = Object.fromEntries(new URL(resp.url!).searchParams.entries());
        const proxyData = await fetchCmsProxy({ uuid, ...proxyParams });
        await setProxy({ url: proxyParams.url, text: proxyData });
      };

      try {
        if (!resp.parse && resp.url.startsWith(PROXY_API)) await materializeProxy();
      } catch {}

      const playable = await checkPlayable(resp.url, headerRaw);
      if (playable) return result(playable.url, playable.headers, false);
    }

    // 3. jx 解析线路：按 flag 过滤后优先默认线路；jx=1 但无匹配 flag 时退回全局线路兜底。
    //    独立捕获异常，解析线路不可用不影响后续嗅探
    try {
      const activeResp = await fetchAnalyzeActive();
      const analyzeList: AnalyzeItem[] = Array.isArray(activeResp?.list) ? activeResp.list : [];
      const defaultId = String(activeResp?.default?.id ?? '');
      const filtered = analyzeList.filter((item) => (item.flag ?? []).includes(flag));
      const picked =
        filtered.find((item) => item.id === defaultId) ??
        filtered[0] ??
        (resp.jx === 1 ? (analyzeList.find((item) => item.id === defaultId) ?? analyzeList[0]) : undefined);

      if (picked) {
        const parseRes = await fetchParse({ id: picked.id, url: resp.url || play });
        const parsedUrl = String(parseRes?.url ?? parseRes?.data?.url ?? '');
        const jxed = await checkPlayable(parsedUrl, parseRes?.headers ?? headerRaw);
        if (jxed) return result(jxed.url, jxed.headers, true);
      }
    } catch {}

    // 4. CDP 嗅探：数据通道依赖脚本/正则从中间页提取真实媒体流
    const sniffTarget = resp.url || play;
    if (isHttp(sniffTarget)) {
      const sniffResp = await cdpSnifferMedia({
        url: sniffTarget,
        options: {
          ...(script.runScript ? { runScript: script.runScript } : {}),
          ...(script.initScript ? { initScript: script.initScript } : {}),
          ...(script.customRegex ? { customRegex: script.customRegex } : {}),
          ...(script.snifferExclude ? { snifferExclude: script.snifferExclude } : {}),
          headers: headerRaw,
        },
      });

      const sniffed = await checkPlayable(String(sniffResp?.url ?? ''), headerRaw);
      if (sniffed) return result(sniffed.url, sniffed.headers, false);
    }
  } catch {}

  return empty;
}

export interface PlaySessionEpisode {
  text: string;
  link: string;
}

/** 直播频道条目（同一播放源内的频道列表，tvbox 式切换用） */
export interface PlaySessionChannel {
  name: string;
  /** 该频道的全部播放线路 */
  urls: string[];
  /** 回看模板（`${mode}-${source}`，与服务端 tbl_channel.playback 一致；无回看能力为空） */
  playback?: string;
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
  /** 影片海报（写播放历史用） */
  pic?: string;
  /** 本地媒体库直链会话（Detail from=library：uuid='' 但确为本地文件，放行历史写入/时间点续播） */
  local?: boolean;
  /** 直播同源频道列表（直播播放界面上下键/确定键切换频道） */
  channels?: PlaySessionChannel[];
  /** 当前频道在 channels 中的下标 */
  channelIndex?: number;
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
