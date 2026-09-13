<template>
  <div class="tv-music-player">
    <!-- 顶部：返回 + 歌名 -->
    <div class="tv-music-player__header">
      <div v-focusable="{ id: 'mp-back' }" class="tv-chip tv-music-player__back" @click="router.back()">
        <t-icon name="chevron-left" />
        <span>{{ t('common.back') }}</span>
      </div>
      <div class="tv-music-player__title">{{ player.current?.name || t('pages.music.title') }}</div>
    </div>

    <!-- 空态：无播放歌曲（onMounted 会跳回音乐页，这里仅兜底） -->
    <div v-if="!player.current" class="tv-music-player__empty">
      <t-icon name="music" size="64px" />
      <div>{{ t('common.empty') }}</div>
    </div>

    <template v-else>
      <!-- 主体：封面 + 歌曲信息 + 歌词 -->
      <div class="tv-music-player__body">
        <div class="tv-music-player__cover" :class="{ 'is-spinning': player.isPlaying }">
          <t-icon v-if="!player.current.picUrl" name="music" size="64px" />
          <img v-else :src="player.current.picUrl" :alt="player.current.name" />
        </div>
        <div class="tv-music-player__info">
          <div class="tv-music-player__name">{{ player.current.name }}</div>
          <div class="tv-music-player__singer">{{ player.current.singer }}</div>
        </div>
        <div class="tv-music-player__lyric">
          <pre v-if="lyricText" class="tv-music-player__lyric-text">{{ lyricText }}</pre>
          <div v-else class="tv-music-player__lyric-empty">{{ t('pages.music.noLyric') }}</div>
        </div>
      </div>

      <!-- 控制区：进度条 + 按钮组 -->
      <div class="tv-music-player__controls">
        <div class="tv-music-player__progress">
          <span class="tv-music-player__time">{{ formatTime(player.currentTime) }}</span>
          <div class="tv-music-player__bar">
            <div class="tv-music-player__bar-fill" :style="{ width: progressPercent }" />
          </div>
          <span class="tv-music-player__time">{{ formatTime(player.duration) }}</span>
        </div>
        <div class="tv-music-player__buttons">
          <div
            v-focusable="{ id: 'mp-mode' }"
            class="tv-music-player__btn"
            :title="t(`pages.music.playMode.${player.playMode}`)"
            @click="cyclePlayMode"
          >
            <t-icon :name="playModeIcon" />
          </div>
          <div
            v-focusable="{ id: 'mp-prev' }"
            class="tv-music-player__btn"
            :title="t('pages.ktv.prevSong')"
            @click="player.prev()"
          >
            <t-icon name="chevron-left-double" />
          </div>
          <div
            v-focusable="{ id: 'mp-play' }"
            class="tv-music-player__btn tv-music-player__btn--primary"
            :title="player.isPlaying ? t('common.pause') : t('common.play')"
            @click="player.togglePlay()"
          >
            <t-icon :name="player.isPlaying ? 'pause' : 'play'" size="32px" />
          </div>
          <div
            v-focusable="{ id: 'mp-next' }"
            class="tv-music-player__btn"
            :title="t('pages.ktv.nextSong')"
            @click="player.next()"
          >
            <t-icon name="chevron-right-double" />
          </div>
          <div
            v-focusable="{ id: 'mp-playlist' }"
            class="tv-music-player__btn"
            :title="t('pages.music.playlist')"
            @click="openPlaylist"
          >
            <t-icon name="queue" />
            <t-badge v-if="player.queue.length" :count="player.queue.length" size="small" />
          </div>
          <div
            v-focusable="{ id: 'mp-location' }"
            class="tv-music-player__btn"
            :title="t(`pages.music.playLocation.${player.playLocation}`)"
            @click="togglePlayLocation"
          >
            <t-icon :name="player.playLocation === 'server' ? 'cast' : 'desktop'" />
          </div>
        </div>
      </div>
    </template>

    <!-- 播放列表浮层（.tv-overlay 隔离焦点作用域） -->
    <div v-if="showPlaylist" class="tv-overlay tv-music-player__playlist">
      <div class="tv-music-player__playlist-title">
        <span>{{ t('pages.music.playlist') }}</span>
        <span class="tv-music-player__playlist-count">{{ player.queue.length }}</span>
      </div>
      <div v-if="!player.queue.length" class="tv-music-player__playlist-empty">{{ t('common.empty') }}</div>
      <template v-else>
        <div class="tv-music-player__playlist-list">
          <div
            v-for="(song, idx) in player.queue"
            :key="`${song.source}-${song.id}-${idx}`"
            v-focusable="{ id: `mp-queue-${idx}` }"
            class="tv-music-player__playlist-item"
            :class="{ 'is-active': player.current?.id === song.id && player.current?.source === song.source }"
            @click="player.play(song)"
          >
            <div class="tv-music-player__playlist-name">{{ song.name }}</div>
            <div class="tv-music-player__playlist-singer">{{ song.singer }}</div>
          </div>
        </div>
        <div
          v-focusable="{ id: 'mp-queue-clear' }"
          class="tv-chip tv-music-player__playlist-clear"
          @click="player.clearQueue()"
        >
          <t-icon name="delete" />
          <span>{{ t('common.clear') }}</span>
        </div>
      </template>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchMusicLyric } from '@/api/music';
import { useMusicPlayerStore } from '@/store';
import type { TvKeyEvent } from '@/tv/keymap';
import { defaultTvKeyHandler, focusTo, setTvKeyHandler } from '@/tv/keymap';
import { useTvOverlay } from '@/tv/useTvOverlay';

const { t } = useI18n();
const router = useRouter();
const player = useMusicPlayerStore();

const lyricText = ref('');
const showPlaylist = ref(false);

const formatTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

/** 进度条填充比例（当前歌曲无时长时保持 0） */
const progressPercent = computed(() => {
  const { currentTime, duration } = player;
  if (!duration) return '0%';
  return `${Math.min(100, (currentTime / duration) * 100)}%`;
});

/** 播放模式图标（与桌面端一致：顺序 swap / 单曲 redo / 随机 shuffle） */
const playModeIcon = computed(() =>
  player.playMode === 'single' ? 'redo' : player.playMode === 'shuffle' ? 'shuffle' : 'swap',
);

const cyclePlayMode = (): void => {
  const modes: Array<'order' | 'single' | 'shuffle'> = ['order', 'single', 'shuffle'];
  const next = modes[(modes.indexOf(player.playMode) + 1) % modes.length];
  player.playMode = next;
};

/** 切换播放位置：本地（浏览器 audio）↔ 服务器（服务器声卡，远程点播机场景） */
const togglePlayLocation = (): void => {
  player.setPlayLocation(player.playLocation === 'local' ? 'server' : 'local');
};

/** 去掉 LRC 时间戳标签（[mm:ss.xx]），仅保留歌词文本行 */
const cleanLrc = (raw: string): string =>
  raw
    .split('\n')
    .map((line) => line.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim())
    .filter((line) => line.length > 0)
    .join('\n');

// 切歌时重新拉取歌词
watch(
  () => player.current,
  (cur) => {
    lyricText.value = '';
    if (!cur) return;
    void fetchMusicLyric({ source: cur.source, id: cur.id })
      .then((resp: any) => {
        lyricText.value = cleanLrc(resp?.lyric ?? '');
      })
      .catch(() => {
        lyricText.value = '';
      });
  },
  { immediate: true },
);

const openPlaylist = (): void => {
  showPlaylist.value = true;
};

// 播放列表浮层：打开聚焦首个条目，关闭焦点回落列表按钮
useTvOverlay({
  visible: showPlaylist,
  openedId: 'mp-queue-0',
  closedId: 'mp-playlist',
  onClose: () => {
    showPlaylist.value = false;
  },
});

/** 遥控器 back：先关播放列表，否则路由后退回音乐列表页 */
const handleTvKey = (event: TvKeyEvent, raw: KeyboardEvent): void => {
  if (event === 'back') {
    raw.preventDefault();
    if (showPlaylist.value) {
      showPlaylist.value = false;
      return;
    }
    router.back();
    return;
  }
  defaultTvKeyHandler(event, raw);
};

let restoreHandler: (() => void) | null = null;

onMounted(() => {
  restoreHandler = setTvKeyHandler(handleTvKey);
  if (!player.current) {
    // 无播放歌曲时跳回音乐列表页（与桌面播放页行为一致）
    router.replace('/tv/music');
    return;
  }
  requestAnimationFrame(() => focusTo('mp-play'));
});

onBeforeUnmount(() => {
  restoreHandler?.();
});
</script>
<style lang="less" scoped>
.tv-music-player {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  background: linear-gradient(180deg, var(--tv-brand-color-light) 0%, var(--tv-bg-page) 45%);
  overflow: hidden;

  &__header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 16px;
    flex-shrink: 0;
  }

  &__back {
    flex-shrink: 0;
  }

  &__title {
    flex: 1;
    text-align: center;
    font-size: 16px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    color: var(--tv-text-secondary);
    font-size: 16px;
  }

  &__body {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 20px;
    overflow: hidden;
    padding: 0 24px;
    min-height: 0;
  }

  &__cover {
    width: 180px;
    height: 180px;
    border-radius: 50%;
    background: var(--tv-bg-card);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--tv-brand-color);
    overflow: hidden;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.35);
    flex-shrink: 0;

    &.is-spinning {
      animation: tv-music-spin 12s linear infinite;
    }

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  &__info {
    text-align: center;
    flex-shrink: 0;
  }

  &__name {
    font-size: 20px;
    font-weight: 600;
    color: var(--tv-text-primary);
  }

  &__singer {
    font-size: 14px;
    color: var(--tv-text-secondary);
    margin-top: 4px;
  }

  &__lyric {
    width: 100%;
    max-width: 720px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    text-align: center;

    &-text {
      white-space: pre-wrap;
      font-size: 15px;
      line-height: 2;
      color: var(--tv-text-primary);
    }

    &-empty {
      color: var(--tv-text-secondary);
      font-size: 14px;
      padding-top: 16px;
    }
  }

  &__controls {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px 24px 20px;
    background: var(--tv-bg-card);
    border-top: 1px solid var(--tv-border);
  }

  &__progress {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  &__time {
    font-size: 12px;
    color: var(--tv-text-secondary);
    min-width: 40px;
    text-align: center;
  }

  &__bar {
    flex: 1;
    height: 4px;
    border-radius: 2px;
    background: var(--tv-bg-card-hover);
    overflow: hidden;
  }

  &__bar-fill {
    height: 100%;
    background: var(--tv-brand-color);
    border-radius: 2px;
    transition: width 0.3s linear;
  }

  &__buttons {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 16px;
  }

  &__btn {
    position: relative;
    width: 52px;
    height: 52px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    cursor: pointer;
    font-size: 24px;
    color: var(--tv-text-primary);
    background: var(--tv-bg-page);
    transition: background 0.15s;

    &.tv-focused {
      background: var(--tv-brand-color);
      color: #fff;
    }

    &--primary {
      width: 64px;
      height: 64px;
      font-size: 32px;
      background: var(--tv-brand-color);
      color: #fff;

      &.tv-focused {
        outline: 3px solid var(--tv-brand-color-light-2);
        outline-offset: 2px;
      }
    }
  }

  &__playlist {
    position: absolute;
    right: 16px;
    top: 16px;
    bottom: 16px;
    width: 400px;
    max-width: calc(100vw - 32px);
    display: flex;
    flex-direction: column;
    background: var(--tv-bg-card);
    border: 1px solid var(--tv-border);
    border-radius: 12px;
    padding: 16px;
    gap: 12px;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);

    &-title {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 16px;
      font-weight: 600;
      flex-shrink: 0;
    }

    &-count {
      font-size: 12px;
      color: var(--tv-text-secondary);
    }

    &-empty {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--tv-text-secondary);
      font-size: 14px;
    }

    &-list {
      flex: 1;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    &-item {
      padding: 10px 12px;
      border-radius: 8px;
      cursor: pointer;
      transition: background 0.15s;

      &.tv-focused {
        background: var(--tv-bg-card-hover);
      }

      &.is-active {
        background: var(--tv-brand-color-light);
        color: var(--tv-brand-color);
      }
    }

    &-name {
      font-size: 14px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    &-singer {
      font-size: 12px;
      color: var(--tv-text-secondary);
      margin-top: 2px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    &-clear {
      align-self: center;
      flex-shrink: 0;
    }
  }
}

@keyframes tv-music-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
