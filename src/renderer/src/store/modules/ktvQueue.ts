import { defineStore } from 'pinia';

import { store } from '@/store';

/** 点歌队列中的一首歌 */
export interface IKtvQueueEntry {
  /** 歌曲哈希 */
  hash: string;
  title: string;
  artist: string;
}

/** 播放模式：顺序 / 单曲循环 / 随机（音乐播放器语义，KTV 队列同样适用） */
export type KtvPlayMode = 'order' | 'single' | 'shuffle';

/** 当前播放项（同步给播放器，避免依赖 route query 的 hash 驱动切歌） */
export interface IKtvQueueState {
  /** 点歌队列（按点歌顺序） */
  queue: IKtvQueueEntry[];
  /** 当前播放项的 hash（null = 无） */
  currentHash: string | null;
  /** 当前播放项标题（进入播放页兜底用） */
  currentTitle: string;
  /** 播放模式 */
  playMode: KtvPlayMode;
}

export const useKtvQueueStore = defineStore('ktvQueue', {
  state: (): IKtvQueueState => ({
    queue: [],
    currentHash: null,
    currentTitle: '',
    playMode: 'order',
  }),
  getters: {
    currentIndex(state): number {
      if (!state.currentHash) return -1;
      return state.queue.findIndex((s) => s.hash === state.currentHash);
    },
    /** 是否有下一首 */
    hasNext(state): boolean {
      const idx = state.queue.findIndex((s) => s.hash === state.currentHash);
      return idx >= 0 && idx < state.queue.length - 1;
    },
  },
  actions: {
    /**
     * 点歌（加入队尾）。返回入队后的序号（0 基）。
     * 重复点同一首跳过（避免歌单重复堆积）。
     */
    enqueue(song: IKtvQueueEntry): number {
      if (this.queue.some((s) => s.hash === song.hash)) {
        return this.queue.findIndex((s) => s.hash === song.hash);
      }
      this.queue.push({ ...song });
      return this.queue.length - 1;
    },
    /** 从队列移除一首（当前播放被移除则停止播放）。 */
    remove(hash: string): void {
      const idx = this.queue.findIndex((s) => s.hash === hash);
      if (idx < 0) return;
      this.queue.splice(idx, 1);
      if (this.currentHash === hash) {
        this.currentHash = null;
        this.currentTitle = '';
      } else if (idx < this.queue.findIndex((s) => s.hash === this.currentHash)) {
        // 移除项位于当前播放之前，序号前移不影响 currentHash
      }
    },
    /** 上移/下移调整优先级（delta = -1 提前 / +1 延后）。 */
    move(hash: string, delta: number): void {
      const idx = this.queue.findIndex((s) => s.hash === hash);
      if (idx < 0) return;
      const target = idx + delta;
      if (target < 0 || target >= this.queue.length) return;
      const [item] = this.queue.splice(idx, 1);
      this.queue.splice(target, 0, item);
    },
    /** 置顶（最高优先级）。 */
    moveTop(hash: string): void {
      const idx = this.queue.findIndex((s) => s.hash === hash);
      if (idx <= 0) return;
      const [item] = this.queue.splice(idx, 1);
      this.queue.unshift(item);
    },
    /** 播放指定项（设为当前；不在队列则加入并置为当前）。 */
    play(hash: string, fallback?: Partial<IKtvQueueEntry>): void {
      let idx = this.queue.findIndex((s) => s.hash === hash);
      if (idx < 0) {
        this.queue.push({
          hash,
          title: fallback?.title ?? '',
          artist: fallback?.artist ?? '',
        });
        idx = this.queue.length - 1;
      }
      this.currentHash = this.queue[idx].hash;
      this.currentTitle = this.queue[idx].title;
    },
    /** 切到下一首（返回下一首 hash，无则 null）。 */
    next(): string | null {
      const idx = this.queue.findIndex((s) => s.hash === this.currentHash);
      if (idx >= 0 && idx < this.queue.length - 1) {
        const item = this.queue[idx + 1];
        this.currentHash = item.hash;
        this.currentTitle = item.title;
        return item.hash;
      }
      return null;
    },
    /** 切到上一首（返回上一首 hash，无则 null）。 */
    prev(): string | null {
      const idx = this.queue.findIndex((s) => s.hash === this.currentHash);
      if (idx > 0) {
        const item = this.queue[idx - 1];
        this.currentHash = item.hash;
        this.currentTitle = item.title;
        return item.hash;
      }
      return null;
    },
    /** 循环切换播放模式：顺序 → 单曲循环 → 随机 → 顺序。 */
    cyclePlayMode(): KtvPlayMode {
      const order: KtvPlayMode[] = ['order', 'single', 'shuffle'];
      const idx = order.indexOf(this.playMode);
      this.playMode = order[(idx + 1) % order.length];
      return this.playMode;
    },
    /**
     * 按播放模式取"下一首" hash 并置为当前（供手动切歌/播完自动连播共用）：
     * - single：返回当前曲自身（由播放器决定重播，不真正切换）；
     * - shuffle：队列内随机取一首（排除当前，队列仅 1 首时返回 null 停在结尾）；
     * - order：按顺序取下一首（同 next()）。
     */
    nextByMode(): string | null {
      if (this.playMode === 'shuffle') {
        if (this.queue.length < 2) return null;
        const others = this.queue.filter((s) => s.hash !== this.currentHash);
        const picked = others[Math.floor(Math.random() * others.length)];
        if (!picked) return null;
        this.currentHash = picked.hash;
        this.currentTitle = picked.title;
        return picked.hash;
      }
      if (this.playMode === 'single') {
        return this.currentHash;
      }
      return this.next();
    },
    /** 清空队列并停止播放。 */
    clear(): void {
      this.queue = [];
      this.currentHash = null;
      this.currentTitle = '';
    },
  },
});

export function getKtvQueueStore() {
  return useKtvQueueStore(store);
}
