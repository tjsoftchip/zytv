import { defineStore } from 'pinia';

import { fetchSiteActive } from '@/api/film';
import { fetchParentalStatus } from '@/api/moment';
import { store } from '@/store';

export interface TvSite {
  id: string;
  /** 站点 key（播放历史的 relateId 即该值） */
  key?: string;
  name: string;
}

const fromResp = (resp: any): TvSite[] =>
  (Array.isArray(resp?.list) ? resp.list : []).map((item: any) => ({
    id: item?.id ?? '',
    key: item?.key ?? '',
    name: item?.name ?? '',
  }));

export const useTvStore = defineStore('tv', {
  state: () => ({
    uuid: '',
    sourceName: '',
    sources: [] as TvSite[],
    lastPlayed: loadLastPlayed(),
  }),
  actions: {
    async ensureSites(force = false): Promise<TvSite[]> {
      if (!force && this.sources.length) return this.sources;
      try {
        const resp = await fetchSiteActive();
        let sites = fromResp(resp);
        // 儿童模式站点白名单：启用且配置了 allowedSites 时仅保留白名单站点（空 = 不过滤）
        try {
          const parental = await fetchParentalStatus();
          const allowed = parental?.data?.allowedSites;
          if (parental?.data?.enabled && Array.isArray(allowed) && allowed.length > 0) {
            sites = sites.filter((s) => (s.key ? allowed.includes(s.key) : false));
          }
        } catch {
          // 家长控制状态获取失败不过滤（降级为全量）
        }
        this.sources = sites;
        if (!this.uuid) {
          const def = resp?.default?.id ? resp.default : this.sources[0];
          if (def) {
            this.uuid = def.id;
            this.sourceName = def.name ?? '';
          }
        }
        // 当前源被白名单过滤掉时回落到第一个可用源
        if (this.sources.length && !this.sources.some((s) => s.id === this.uuid)) {
          this.uuid = this.sources[0].id;
          this.sourceName = this.sources[0].name ?? '';
        }
      } catch {
        this.sources = [];
      }
      return this.sources;
    },
    async setActive(id: string, name: string): Promise<void> {
      this.uuid = id;
      this.sourceName = name;
      await this.ensureSites();
    },
    /** 记录影片最近播放的选集（text$link），持久化到本地供"继续播放" */
    markPlayed(vodId: string, episodeKey: string): void {
      if (!vodId) return;
      // 删后重写让该影片排到末尾，超限时从头部淘汰最久未播放的条目
      delete this.lastPlayed[vodId];
      this.lastPlayed[vodId] = episodeKey;
      saveLastPlayed(this.lastPlayed);
    },
  },
  // 只持久化播放记忆，不持久化站点列表：
  // sources/uuid/sourceName 每次进入 TV 模式都重新拉取，桌面新增的源立即可见
  persist: {
    pick: ['lastPlayed'],
  },
});

/** 上次播放记忆的本地存储键与容量上限（防无限膨胀） */
const LAST_PLAYED_KEY = 'tv-last-played';
const LAST_PLAYED_LIMIT = 500;

function loadLastPlayed(): Record<string, string> {
  try {
    const data = JSON.parse(window.localStorage.getItem(LAST_PLAYED_KEY) || '{}');
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function saveLastPlayed(map: Record<string, string>): void {
  try {
    const keys = Object.keys(map);
    const overflow = keys.length - LAST_PLAYED_LIMIT;
    for (let i = 0; i < overflow; i++) delete map[keys[i]];
    window.localStorage.setItem(LAST_PLAYED_KEY, JSON.stringify(map));
  } catch {
    /* 存储不可用时静默降级为仅本次会话生效 */
  }
}

export function getTvStore() {
  return useTvStore(store);
}
