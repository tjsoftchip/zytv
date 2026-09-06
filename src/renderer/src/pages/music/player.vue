<template>
  <div class="music-player-page">
    <!-- 顶部返回 -->
    <div class="player-header">
      <t-button theme="default" variant="text" @click="router.back()">
        <t-icon name="chevron-left" />
        {{ $t('common.back') }}
      </t-button>
      <span class="player-header__title">{{ player.current?.name || $t('pages.music.noLyric') }}</span>
    </div>

    <!-- 主体：封面 + 歌词 + 控制 -->
    <div class="player-body">
      <!-- 封面区域 -->
      <div class="player-cover">
        <div class="player-cover__disc" :class="{ 'is-spinning': player.isPlaying }">
          <t-icon v-if="!player.current?.picUrl" name="music" size="64px" />
          <img v-else :src="player.current.picUrl" :alt="player.current.name" />
        </div>
        <div v-if="player.current" class="player-cover__info">
          <div class="player-cover__name">{{ player.current.name }}</div>
          <div class="player-cover__singer">{{ player.current.singer }}</div>
        </div>
      </div>

      <!-- 歌词区域 -->
      <div class="player-lyric">
        <pre v-if="lyricText" class="player-lyric__text">{{ lyricText }}</pre>
        <div v-else class="player-lyric__empty">{{ $t('pages.music.noLyric') }}</div>
      </div>
    </div>

    <!-- 底部控制栏 -->
    <div class="player-controls">
      <!-- 进度条 -->
      <div class="player-progress">
        <span class="player-progress__time">{{ formatTime(player.currentTime) }}</span>
        <t-slider
          :value="player.currentTime"
          :max="player.duration || 1"
          :step="1"
          :disabled="!player.current"
          class="player-progress__bar"
          @change="onSeek"
        />
        <span class="player-progress__time">{{ formatTime(player.duration) }}</span>
      </div>

      <!-- 播放控制 -->
      <div class="player-actions">
        <t-button theme="default" variant="text" size="large" @click="player.togglePlay()">
          <t-icon :name="player.isPlaying ? 'pause-circle-filled' : 'play-circle-filled'" size="40px" />
        </t-button>
      </div>

      <!-- 底部工具栏 -->
      <div class="player-toolbar">
        <t-button theme="default" variant="text" size="small" :disabled="!player.current" @click="handleCollect">
          <t-icon name="heart" />
          <span>{{ $t('pages.music.collect') }}</span>
        </t-button>
        <t-button theme="default" variant="text" size="small" @click="player.prev()">
          <t-icon name="chevron-left-double" />
        </t-button>
        <t-button theme="default" variant="text" size="small" @click="player.next()">
          <t-icon name="chevron-right-double" />
        </t-button>
        <t-button theme="default" variant="text" size="small" @click="toggleLyric">
          <t-icon name="file" />
          <span>{{ $t('common.lyric') }}</span>
        </t-button>
        <t-button theme="default" variant="text" size="small" @click="player.togglePlaylist()">
          <t-icon name="queue" />
          <t-badge v-if="player.queue.length" :count="player.queue.length" size="small" />
        </t-button>
      </div>
    </div>

    <!-- 播放列表抽屉（复用音乐页同一组件逻辑） -->
    <t-drawer v-model:visible="player.showPlaylist" :header="$t('pages.music.playlist')" :size="360" placement="right">
      <div v-if="!player.queue.length" class="playlist-empty">{{ $t('common.empty') }}</div>
      <template v-else>
        <div class="playlist-actions">
          <t-button theme="default" size="small" @click="player.clearQueue()">{{ $t('common.clear') }}</t-button>
        </div>
        <div class="playlist-list">
          <div
            v-for="(song, idx) in player.queue"
            :key="`${song.source}-${song.id}-${idx}`"
            class="playlist-item"
            :class="{ 'is-active': player.current?.id === song.id && player.current?.source === song.source }"
            @click="player.play(song)"
          >
            <div class="playlist-item__info">
              <div class="playlist-item__name">{{ song.name }}</div>
              <div class="playlist-item__singer">{{ song.singer }}</div>
            </div>
            <t-button theme="default" variant="text" size="small" @click.stop="player.removeFromQueue(idx)">
              <t-icon name="close" size="16px" />
            </t-button>
          </div>
        </div>
      </template>
    </t-drawer>
  </div>
</template>
<script setup lang="ts">
import { MessagePlugin } from 'tdesign-vue-next';
import { onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { addMusicPlaylistSong, fetchMusicLyric } from '@/api/music';
import { t } from '@/locales';
import { useMusicPlayerStore } from '@/store';

const router = useRouter();
const player = useMusicPlayerStore();

const lyricText = ref('');
const showLyric = ref(true);

const formatTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

const onSeek = (value: number): void => {
  player.updateProgress(value, player.duration);
  // 通过 store 的 currentTime 驱动 GlobalAudio 的 currentTime（需额外实现 seek）
  // 暂用事件总线或直接 DOM 操作——简化方案：store 提供 seekTo
};

const toggleLyric = (): void => {
  showLyric.value = !showLyric.value;
};

const handleCollect = async (): Promise<void> => {
  if (!player.current) return;
  try {
    const resp: any = await addMusicPlaylistSong({
      song: {
        id: player.current.id,
        name: player.current.name,
        singer: player.current.singer,
        albumName: player.current.albumName,
        interval: player.current.interval,
        source: player.current.source,
      },
    });
    MessagePlugin.success(resp?.added ? t('pages.music.collectDone') : t('pages.music.collectDuplicated'));
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

// 切歌时自动拉取歌词
watch(
  () => player.current,
  async (cur) => {
    if (!cur) {
      lyricText.value = '';
      return;
    }
    try {
      const resp: any = await fetchMusicLyric({ source: cur.source, id: cur.id });
      lyricText.value = resp?.lyric || '';
    } catch {
      lyricText.value = '';
    }
  },
  { immediate: true },
);

onMounted(() => {
  if (!player.current) {
    // 无播放歌曲时跳回音乐列表页
    router.replace('/music');
  }
});
</script>
<style lang="less" scoped>
.music-player-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: linear-gradient(180deg, var(--td-brand-color-light) 0%, var(--td-bg-color-page) 40%);
  overflow: hidden;
}

.player-header {
  display: flex;
  align-items: center;
  gap: var(--td-size-2);
  padding: var(--td-size-2) var(--td-size-3);
  flex-shrink: 0;

  &__title {
    font-size: 14px;
    font-weight: 500;
    flex: 1;
    text-align: center;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.player-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--td-size-4);
  overflow: hidden;
  padding: 0 var(--td-size-4);
}

.player-cover {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--td-size-3);

  &__disc {
    width: 200px;
    height: 200px;
    border-radius: 50%;
    background: var(--td-bg-color-container);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--td-brand-color);
    overflow: hidden;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.12);

    &.is-spinning {
      animation: spin 12s linear infinite;
    }

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  &__info {
    text-align: center;
  }

  &__name {
    font-size: 18px;
    font-weight: 600;
  }

  &__singer {
    font-size: 14px;
    color: var(--td-text-color-secondary);
    margin-top: 4px;
  }
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.player-lyric {
  flex: 1;
  overflow: auto;
  text-align: center;
  max-height: 200px;
  width: 100%;

  &__text {
    white-space: pre-wrap;
    font-size: 14px;
    line-height: 2;
    color: var(--td-text-color-primary);
  }

  &__empty {
    color: var(--td-text-color-secondary);
    font-size: 14px;
    padding-top: var(--td-size-4);
  }
}

.player-controls {
  flex-shrink: 0;
  padding: var(--td-size-3) var(--td-size-4);
  display: flex;
  flex-direction: column;
  gap: var(--td-size-2);
}

.player-progress {
  display: flex;
  align-items: center;
  gap: var(--td-size-2);

  &__time {
    font-size: 11px;
    color: var(--td-text-color-secondary);
    min-width: 36px;
    text-align: center;
  }

  &__bar {
    flex: 1;
  }
}

.player-actions {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: var(--td-size-4);
}

.player-toolbar {
  display: flex;
  justify-content: space-around;
  align-items: center;
  padding-top: var(--td-size-2);
  border-top: 1px solid var(--td-component-border);
}

.playlist-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 120px;
  color: var(--td-text-color-secondary);
  font-size: 14px;
}

.playlist-actions {
  display: flex;
  gap: var(--td-size-3);
  margin-bottom: var(--td-size-3);
}

.playlist-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.playlist-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--td-size-2) var(--td-size-3);
  border-radius: var(--td-radius-small);
  cursor: pointer;
  transition: background 0.15s;

  &:hover {
    background: var(--td-bg-color-container-hover);
  }
  &.is-active {
    background: var(--td-brand-color-light);
    color: var(--td-brand-color);
  }

  &__info {
    flex: 1;
    min-width: 0;
  }
  &__name {
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  &__singer {
    font-size: 11px;
    color: var(--td-text-color-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
