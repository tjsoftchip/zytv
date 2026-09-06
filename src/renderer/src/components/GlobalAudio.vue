<template>
  <audio
    v-if="player.audioUrl"
    ref="audioRef"
    :src="player.audioUrl"
    :autoplay="player.isPlaying"
    @timeupdate="onTimeUpdate"
    @ended="player.onEnded()"
    @play="onPlayStart"
    @pause="player.isPlaying = false"
    @error="handleError"
  />
</template>
<script setup lang="ts">
import { MessagePlugin } from 'tdesign-vue-next';
import { ref, watch } from 'vue';

import { useMusicPlayerStore } from '@/store';

const player = useMusicPlayerStore();
const audioRef = ref<HTMLAudioElement>();

// 播放/暂停由 store isPlaying 驱动（路由切换不销毁组件，audio 持续存在）
watch(
  () => player.isPlaying,
  (playing) => {
    const el = audioRef.value;
    if (!el) return;
    if (playing && el.paused) void el.play().catch(() => {});
    if (!playing && !el.paused) el.pause();
  },
);

// 音量同步
watch(
  () => player.volume,
  (vol) => {
    if (audioRef.value) audioRef.value.volume = vol;
  },
);

const onTimeUpdate = (): void => {
  const el = audioRef.value;
  if (el) player.updateProgress(el.currentTime, el.duration || 0);
};

/** 播放成功后才入队（失败歌曲不污染队列） */
const onPlayStart = (): void => {
  player.isPlaying = true;
  if (player.current) player.enqueue(player.current);
};

const handleError = (): void => {
  player.isPlaying = false;
  MessagePlugin.error('播放失败，自动切换下一首');
  player.onError();
};
</script>
