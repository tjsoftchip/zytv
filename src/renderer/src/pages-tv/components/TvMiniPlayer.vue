<template>
  <div v-if="store.session && store.url" v-focusable="{ id: 'mini-player' }" class="tv-mini-player" @click="expand">
    <video ref="videoRef" class="tv-mini-player__video" playsinline @loadedmetadata="onLoaded" />
    <div class="tv-mini-player__bar">
      <t-icon name="play-circle" />
      <span class="tv-mini-player__title">{{ store.session.name }}</span>
      <span v-if="store.episodeText" class="tv-mini-player__ep">{{ store.episodeText }}</span>
      <div class="tv-mini-player__close" @click.stop="close">
        <t-icon name="close" />
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { getMiniPlayerStore } from '@/store/modules/miniPlayer';
import { defaultTvKeyHandler, setTvKeyHandler } from '@/tv/keymap';
import { buildPlayQuery } from '@/tv/play';

/**
 * TV 小窗播放器：TvLayout 层挂载（首页/列表页右下角）。
 * 数据来自 miniPlayer store（Player 页最小化时写入）：
 * 直接 <video> 播已解析直链，从 startAt 续播；OK 回全屏（携带进度），
 * close 结束会话。mpv 会话不支持小窗（独立窗口/X11 --wid 限制），仅内置播放器。
 */
const store = getMiniPlayerStore();
const router = useRouter();

const videoRef = ref<HTMLVideoElement | null>(null);

/** OK 键回全屏：Player 页从 store.startAt 续播 */
const expand = (): void => {
  const s = store.session;
  if (!s) return;
  // 同步当前播放进度给全屏恢复
  store.startAt = videoRef.value?.currentTime ?? store.startAt;
  router.push(`/tv/player?data=${buildPlayQuery(s)}`);
};

const close = (): void => {
  videoRef.value?.pause();
  store.clear();
};

/** 遥控键：OK=回全屏（click 已处理），back=关小窗（仅小窗显示时，否则交还默认链路） */
const handleKey = (key: string, raw: KeyboardEvent): void => {
  if (key === 'back' && store.session && store.url) {
    close();
    raw.preventDefault();
    return;
  }
  defaultTvKeyHandler(key as never, raw);
};
const unsetKeyHandler = setTvKeyHandler(handleKey);

// 会话变化：换源起播/暂停（mini 挂载期间 Player 页已 unmount，无人抢音频）
const startPlay = (): void => {
  const video = videoRef.value;
  if (!video || !store.url) return;
  if (video.src !== store.url) video.src = store.url;
  video.currentTime = store.startAt || 0;
  void video.play().catch(() => undefined);
};

watch(
  () => [store.session, store.url] as const,
  ([session]) => {
    if (session && store.url) startPlay();
    else videoRef.value?.pause();
  },
  { immediate: true, deep: false },
);

const onLoaded = (): void => {
  // metadata 后再校准一次起点（src 复用时 seek）
  if (videoRef.value && store.startAt > 1) videoRef.value.currentTime = store.startAt;
};

onBeforeUnmount(() => {
  unsetKeyHandler();
  videoRef.value?.pause();
});
</script>
