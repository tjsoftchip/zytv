import { defineStore } from 'pinia';

import { fetchSiteActive } from '@/api/film';
import { store } from '@/store';

export interface TvSite {
  id: string;
  name: string;
}

const fromResp = (resp: any): TvSite[] =>
  (Array.isArray(resp?.list) ? resp.list : []).map((item: any) => ({
    id: item?.id ?? '',
    name: item?.name ?? '',
  }));

export const useTvStore = defineStore('tv', {
  state: () => ({
    uuid: '',
    sourceName: '',
    sources: [] as TvSite[],
    lastPlayed: {} as Record<string, string>,
  }),
  getters: {
    hasSource: (state): boolean => !!state.uuid,
  },
  actions: {
    async ensureSites(force = false): Promise<TvSite[]> {
      if (!force && this.sources.length) return this.sources;
      try {
        const resp = await fetchSiteActive();
        this.sources = fromResp(resp);
        if (!this.uuid) {
          const def = resp?.default?.id ? resp.default : this.sources[0];
          if (def) {
            this.uuid = def.id;
            this.sourceName = def.name ?? '';
          }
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
    markPlayed(vodId: string, episodeKey: string): void {
      this.lastPlayed[vodId] = episodeKey;
    },
  },
});

export function getTvStore() {
  return useTvStore(store);
}
