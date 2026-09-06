import { PREFIX_API } from '@shared/config/env';
import type { IMusicSong } from '@shared/types/music';
import { defineStore } from 'pinia';

import {
  serverPlayerNext,
  serverPlayerPlay,
  serverPlayerStatus,
  serverPlayerStop,
  serverPlayerToggle,
} from '@/api/serverPlayer';
import { store } from '@/store';

export type MusicPlayMode = 'order' | 'single' | 'shuffle';

export type MusicPlayLocation = 'local' | 'server';

export interface IMusicPlayerState {
  /** 当前播放歌曲 */
  current: IMusicSong | null;
  /** 播放队列（搜索结果 / 歌单 / 榜单加载的歌曲列表） */
  queue: IMusicSong[];
  /** 是否正在播放 */
  isPlaying: boolean;
  /** 播放 URL（由 current + resolveSource 计算；server 模式为空） */
  audioUrl: string;
  /** 播放解析源（lx userApi / MusicFree 插件 id；空=用歌曲自身源） */
  resolveSource: string;
  /** 播放模式 */
  playMode: MusicPlayMode;
  /** 播放位置：local=浏览器播放 / server=服务器声卡播放（远程点播机） */
  playLocation: MusicPlayLocation;
  /** 音量 0-1 */
  volume: number;
  /** 当前播放进度（秒） */
  currentTime: number;
  /** 总时长（秒） */
  duration: number;
  /** 是否展开播放列表面板 */
  showPlaylist: boolean;
}

function buildStreamUrl(song: IMusicSong, resolve?: string): string {
  const base = `${PREFIX_API}/v1/music/stream?source=${encodeURIComponent(song.source)}&id=${encodeURIComponent(song.id)}`;
  return resolve ? `${base}&resolve=${encodeURIComponent(resolve)}` : base;
}

export const useMusicPlayerStore = defineStore('musicPlayer', {
  state: (): IMusicPlayerState => ({
    current: null,
    queue: [],
    isPlaying: false,
    audioUrl: '',
    resolveSource: '',
    playMode: 'order',
    playLocation: 'local',
    volume: 1,
    currentTime: 0,
    duration: 0,
    showPlaylist: false,
  }),

  getters: {
    currentIndex(state): number {
      if (!state.current) return -1;
      return state.queue.findIndex((s) => s.id === state.current!.id && s.source === state.current!.source);
    },
    hasNext(): boolean {
      const idx = this.currentIndex;
      return idx >= 0 && idx < this.queue.length - 1;
    },
    hasPrev(): boolean {
      return this.currentIndex > 0;
    },
  },

  actions: {
    /** 播放指定歌曲（默认不加入队列；GlobalAudio play 事件成功后才入队，避免失败歌曲污染队列） */
    play(song: IMusicSong, addToQueue = false): void {
      this.current = song;
      this.isPlaying = true;
      this.currentTime = 0;
      if (this.playLocation === 'server') {
        // 服务器播放：不设 audioUrl（GlobalAudio 不渲染），指令交给 ServerPlayerService
        this.audioUrl = '';
        void serverPlayerPlay({
          source: song.source,
          id: song.id,
          name: song.name,
          singer: song.singer,
          quality: '320k',
        }).catch((error) => {
          this.isPlaying = false;
          console.warn('[musicPlayer] server play failed:', (error as Error).message);
        });
        this.startStatusPolling();
      } else {
        this.audioUrl = buildStreamUrl(song, this.resolveSource || undefined);
      }
      if (addToQueue && !this.queue.some((s) => s.id === song.id && s.source === song.source)) {
        this.queue.unshift(song);
      }
    },

    /** 暂停 */
    pause(): void {
      if (this.playLocation === 'server') {
        void serverPlayerToggle().catch(() => {});
      }
      this.isPlaying = false;
    },

    /** 恢复播放 */
    resume(): void {
      if (this.playLocation === 'server') {
        void serverPlayerToggle().catch(() => {});
      }
      if (this.current) this.isPlaying = true;
    },

    /** 切换播放/暂停 */
    togglePlay(): void {
      if (this.isPlaying) this.pause();
      else this.resume();
    },

    /** 下一首 */
    next(): void {
      if (!this.queue.length) return;
      if (this.playLocation === 'server') {
        // 服务器播放：队列由 ServerPlayerService 维护，next 指令交给后端
        void serverPlayerNext().catch(() => {});
        return;
      }
      const idx = this.currentIndex;
      if (this.playMode === 'shuffle') {
        const rand = Math.floor(Math.random() * this.queue.length);
        this.play(this.queue[rand]);
      } else if (this.playMode === 'single') {
        // 单曲循环：重新播放当前
        if (this.current) this.play(this.current);
      } else {
        // 顺序播放
        const nextIdx = idx >= 0 ? (idx + 1) % this.queue.length : 0;
        this.play(this.queue[nextIdx]);
      }
    },

    /** 上一首 */
    prev(): void {
      if (!this.queue.length) return;
      const idx = this.currentIndex;
      const prevIdx = idx > 0 ? idx - 1 : this.queue.length - 1;
      this.play(this.queue[prevIdx]);
    },

    /** 设置队列（替换）并可选播放第一首 */
    setQueue(songs: IMusicSong[], autoPlay = false): void {
      this.queue = [...songs];
      if (autoPlay && songs.length) {
        this.play(songs[0]);
      }
    },

    /** 加入队列尾部（去重） */
    enqueue(song: IMusicSong): boolean {
      if (this.queue.some((s) => s.id === song.id && s.source === song.source)) return false;
      this.queue.push(song);
      return true;
    },

    /** 从队列移除 */
    removeFromQueue(index: number): void {
      if (index < 0 || index >= this.queue.length) return;
      const removed = this.queue.splice(index, 1)[0];
      // 如果删的是当前播放歌曲，自动切下一首
      if (this.current && removed.id === this.current.id && removed.source === this.current.source) {
        if (this.queue.length) {
          this.next();
        } else {
          this.current = null;
          this.audioUrl = '';
          this.isPlaying = false;
        }
      }
    },

    /** 清空队列 */
    clearQueue(): void {
      this.queue = [];
      this.current = null;
      this.audioUrl = '';
      this.isPlaying = false;
    },

    /** 停止音乐播放（不清队列）：KTV/视频开始播放时调用，避免音乐与视频声音叠加 */
    stop(): void {
      if (this.playLocation === 'server') {
        void serverPlayerStop().catch(() => {});
      }
      this.isPlaying = false;
      this.audioUrl = '';
      this.currentTime = 0;
      this.duration = 0;
    },

    /** 切换解析源（重新构建当前歌曲 URL） */
    setResolveSource(resolve: string): void {
      this.resolveSource = resolve;
      if (this.current) {
        this.audioUrl = buildStreamUrl(this.current, resolve || undefined);
      }
    },

    /** 更新播放进度（由 audio timeupdate 事件驱动） */
    updateProgress(currentTime: number, duration: number): void {
      this.currentTime = currentTime;
      this.duration = duration;
    },

    /** 播放结束（audio ended 事件） */
    onEnded(): void {
      this.isPlaying = false;
      if (this.playMode === 'single' && this.current) {
        this.play(this.current);
      } else {
        this.next();
      }
    },

    /** 播放失败（audio error 事件）→ 尝试自动换源回调或切下一首 */
    onError(): void {
      if (!this.current) return;
      const failed = this.current;
      this.isPlaying = false;
      // 注册的自动换源回调（由音乐页面设置）优先于简单切歌
      if (this._errorCallback) {
        this._errorCallback(failed);
        return;
      }
      this.next();
    },

    /** 音乐页面注册的自动换源回调（接收失败歌曲，由页面层实现搜索换源逻辑） */
    _errorCallback: null as ((song: IMusicSong) => void) | null,
    onErrorCallback(cb: (song: IMusicSong) => void): void {
      this._errorCallback = cb;
    },

    togglePlaylist(): void {
      this.showPlaylist = !this.showPlaylist;
    },

    // ---- 服务器播放状态同步（P0：轮询 /status） ----
    /** 切换播放位置（local=浏览器 / server=服务器声卡） */
    setPlayLocation(location: MusicPlayLocation): void {
      if (this.playLocation === location) return;
      if (location === 'server') {
        this.playLocation = 'server';
        this.audioUrl = '';
        this.isPlaying = false;
        // 已有当前歌曲：直接推送到服务器播放
        if (this.current) {
          void serverPlayerPlay({
            source: this.current.source,
            id: this.current.id,
            name: this.current.name,
            singer: this.current.singer,
            quality: '320k',
          }).catch(() => {});
          this.startStatusPolling();
        }
      } else {
        // 切回本地：停止服务器播放并停轮询
        this.playLocation = 'local';
        void serverPlayerStop().catch(() => {});
        this.stopStatusPolling();
        this.isPlaying = false;
        this.currentTime = 0;
        this.duration = 0;
      }
    },
    _pollTimer: null as ReturnType<typeof setInterval> | null,
    startStatusPolling(): void {
      this.stopStatusPolling();
      this._pollTimer = setInterval(() => {
        void serverPlayerStatus()
          .then((resp: any) => {
            const data = resp?.data ?? resp;
            if (data?.current) {
              this.current = {
                id: data.current.id,
                name: data.current.name || this.current?.name || '',
                singer: data.current.singer || this.current?.singer || '',
                source: data.current.source,
              };
              this.isPlaying = !!data.playing;
            } else {
              // 服务器已停止（自然播放结束/手动 stop）→ 同步停止
              this.isPlaying = false;
              this.currentTime = 0;
              this.duration = 0;
            }
          })
          .catch(() => {});
      }, 2000);
    },
    stopStatusPolling(): void {
      if (this._pollTimer) {
        clearInterval(this._pollTimer);
        this._pollTimer = null;
      }
    },
  },
  // 只持久化音量与播放模式；播放状态（current/queue/audioUrl/isPlaying）是会话状态，重启后必须为空，否则会"打开即自动播放"
  persist: {
    pick: ['volume', 'playMode'],
  },
});

export function getMusicPlayerStore() {
  return useMusicPlayerStore(store);
}
