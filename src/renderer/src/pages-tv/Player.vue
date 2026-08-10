<template>
  <div class="tv-player">
    <div class="tv-player__header">
      <div v-focusable="{ id: 'btn-back' }" class="tv-card tv-card--action" @click="goBack">
        <t-icon name="chevron-left" class="tv-card__icon" />
        <span class="tv-card__label">{{ t('common.back') }}</span>
      </div>
    </div>

    <div ref="containerEl" class="tv-player__body"></div>

    <div class="tv-player__controls">
      <div v-focusable="{ id: 'ctrl-play' }" class="tv-card tv-card--action" @click="togglePlay">
        <t-icon :name="isPlaying ? 'pause' : 'play'" class="tv-card__icon" />
      </div>
      <div v-focusable="{ id: 'ctrl-backward' }" class="tv-card tv-card--action" @click="seek(-10)">
        <t-icon name="chevron-left-double" class="tv-card__icon" />
      </div>
      <div v-focusable="{ id: 'ctrl-forward' }" class="tv-card tv-card--action" @click="seek(10)">
        <t-icon name="chevron-right-double" class="tv-card__icon" />
      </div>
      <div v-focusable="{ id: 'ctrl-volume-down' }" class="tv-card tv-card--action" @click="changeVolume(-0.1)">
        <t-icon name="sound-down" class="tv-card__icon" />
      </div>
      <div v-focusable="{ id: 'ctrl-volume-up' }" class="tv-card tv-card--action" @click="changeVolume(0.1)">
        <t-icon name="sound-up" class="tv-card__icon" />
      </div>
      <div v-focusable="{ id: 'ctrl-mute' }" class="tv-card tv-card--action" @click="toggleMute">
        <t-icon :name="isMuted ? 'mute' : 'sound'" class="tv-card__icon" />
      </div>
      <div v-focusable="{ id: 'ctrl-subtitle' }" class="tv-card tv-card--action" @click="toggleSubtitle">
        <t-icon name="caption" class="tv-card__icon" />
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import Artplayer from 'artplayer';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { focusTo } from '@/tv/keymap';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();

const containerEl = ref<HTMLElement | null>(null);
const isPlaying = ref(false);
const isMuted = ref(false);
const subtitleVisible = ref(false);

let art: Artplayer | null = null;

const playUrl = ref('');
const playType = ref('');

const goBack = (): void => {
  router.back();
};

const togglePlay = (): void => {
  if (!art) return;
  if (art.playing) {
    art.pause();
  } else {
    art.play();
  }
};

const seek = (delta: number): void => {
  if (!art) return;
  art.currentTime = Math.max(0, Math.min(art.duration || 0, art.currentTime + delta));
};

const changeVolume = (delta: number): void => {
  if (!art) return;
  art.volume = Math.max(0, Math.min(1, art.volume + delta));
  if (art.muted && delta > 0) art.muted = false;
};

const toggleMute = (): void => {
  if (!art) return;
  art.muted = !art.muted;
};

const toggleSubtitle = (): void => {
  if (!art) return;
  // ArtPlayer 字幕通过.subtitle.show 控制；无字幕时为 no-op
  const ctrl = (art as any).subtitle;
  if (!ctrl || typeof ctrl.show === 'undefined') return;
  ctrl.show = !ctrl.show;
  subtitleVisible.value = ctrl.show;
};

const buildArt = (): Artplayer => {
  // m3u8/HLS 源必须用 hls 类型解码（否则原生 video 报 NotSupportedError）；
  // 直播源（type=live）多为 m3u8 流且常无 .m3u8 后缀，也强制 hls
  const type = playUrl.value.includes('.m3u8') || playType.value === 'live' ? 'hls' : playType.value || '';
  return new Artplayer({
    container: containerEl.value as HTMLDivElement,
    url: playUrl.value,
    type,
    volume: 0.8,
    autoplay: true,
    pip: false,
    setting: true,
    playbackRate: true,
    fullscreen: true,
    fullscreenWeb: true,
    subtitleOffset: true,
    miniProgressBar: true,
    lock: true, // TV 模式锁定控制条，避免遥控器误触
    fastForward: true,
    theme: '#0052d9',
    lang: 'zh-cn',
  });
};

const syncState = (): void => {
  if (!art) return;
  isPlaying.value = art.playing;
  isMuted.value = art.muted;
};

onMounted(() => {
  playUrl.value = decodeURIComponent((route.query.url as string) || '');
  playType.value = (route.query.type as string) || '';

  if (!playUrl.value || !containerEl.value) return;

  art = buildArt();
  art.on('ready', () => {
    syncState();
    focusTo('btn-back');
  });
  art.on('video:playing', syncState);
  art.on('video:pause', syncState);
  art.on('video:volumechange', syncState);
  art.on('video:ratechange', syncState);
});

onBeforeUnmount(() => {
  if (art) {
    art.destroy(false);
    art = null;
  }
});
</script>
<style lang="less" scoped>
.tv-player {
  display: flex;
  flex-direction: column;
  height: 100vh;
  padding: var(--tv-spacing-xl);
}

.tv-player__header {
  margin-bottom: var(--tv-spacing-lg);
}

.tv-player__body {
  flex: 1;
  min-height: 400px;
  background: #000;
  border-radius: 12px;
  overflow: hidden;

  :deep(.art-video-player) {
    width: 100%;
    height: 100%;
  }
}

.tv-player__controls {
  display: flex;
  gap: var(--tv-spacing-md);
  justify-content: center;
  margin-top: var(--tv-spacing-lg);
  flex-wrap: wrap;
}
</style>
