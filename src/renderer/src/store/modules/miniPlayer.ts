import { defineStore } from 'pinia';

import { store } from '@/store';
import type { PlaySession } from '@/tv/play';

/**
 * TV 小窗播放会话（内存态，不持久化）：
 * Player 页"最小化"时把会话 + 已解析直链 + 当前进度快照进来，
 * TvLayout 右下角 mini 播放器用直链续播；OK 回全屏时 Player 页
 * 从这里恢复会话（startAt 起播），恢复后即清空。
 */
export const useMiniPlayerStore = defineStore('tvMiniPlayer', {
  state: () => ({
    session: null as PlaySession | null,
    /** 已解析的可播直链（内置播放器 resolvePlayUrl 的产物，mini video 直接播） */
    url: '',
    headers: {} as Record<string, string>,
    /** 最小化时刻的播放进度（秒），mini 起播与回全屏续播都用它 */
    startAt: 0,
    /** 当前选集文案（OSD 展示） */
    episodeText: '',
  }),
  // 会话含临时解析直链，重启即失效——禁用全局 auto 持久化
  persist: false,
  actions: {
    set(payload: {
      session: PlaySession;
      url: string;
      headers?: Record<string, string>;
      startAt: number;
      episodeText?: string;
    }) {
      this.session = payload.session;
      this.url = payload.url;
      this.headers = payload.headers ?? {};
      this.startAt = payload.startAt;
      this.episodeText = payload.episodeText ?? '';
    },
    /** 取走会话（回全屏恢复用），取后即清 */
    consume(): { session: PlaySession; startAt: number } | null {
      if (!this.session) return null;
      const result = { session: this.session, startAt: this.startAt };
      this.clear();
      return result;
    },
    clear(): void {
      this.session = null;
      this.url = '';
      this.headers = {};
      this.startAt = 0;
      this.episodeText = '';
    },
  },
});

export function getMiniPlayerStore() {
  return useMiniPlayerStore(store);
}
