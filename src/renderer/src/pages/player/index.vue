<template>
  <div class="layout-player">
    <t-layout :class="[`${prefix}-layout`]">
      <t-header class="drag-region" :class="[`${prefix}-header`, active.headerPin ? 'pin' : '']">
        <l-header :title="title" :browse="headerFormData.browse" @browse="handleBrowse" />
      </t-header>
      <t-layout :class="[`${prefix}-main`]">
        <t-content :class="[`${prefix}-content`]">
          <div :class="[`${prefix}-content-container`]">
            <multi-player ref="playerRef" class="media-player" @update-time="onTimeUpdate" />
            <div class="dock-show" @click="toggleAside">
              <chevron-left-icon v-if="active.aside" class="dock-icon" />
              <chevron-right-icon v-else class="dock-icon" />
            </div>
          </div>
        </t-content>
        <t-aside v-show="!active.aside" :class="[`${prefix}-aside`]">
          <div :class="[`${prefix}-aside-container`]">
            <component
              :is="currentAsideComponent"
              class="container-aside"
              :store="playerStoreFormData"
              :process="processFormData"
              @barrage="updateBarrage"
              @create="handlePlayerCreate"
              @pause="handlePlayerPause"
              @seek="handlePlayerSeek"
              @update="updateConf"
            />
          </div>
        </t-aside>
      </t-layout>
    </t-layout>
  </div>
</template>
<script setup lang="ts">
import { APP_NAME } from '@shared/config/appInfo';
import { PREFIX_API, SYSTEM_M3U8_AD_REMOVE_API } from '@shared/config/env';
import { IPC_CHANNEL } from '@shared/config/ipcChannel';
import { PLAYER_TYPE } from '@shared/config/setting';
import { WINDOW_NAME } from '@shared/config/window';
import { isArray, isArrayEmpty } from '@shared/modules/validate';
import type { IBarrageResult } from '@shared/types/barrage';
import { merge } from 'es-toolkit';
import { ChevronLeftIcon, ChevronRightIcon } from 'tdesign-icons-vue-next';
import { MessagePlugin } from 'tdesign-vue-next';
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue';

import type { IMultiPlayerOptions, IMultiPlayerType, MultiPlayerInstance } from '@/components/multi-player';
import { MultiPlayer } from '@/components/multi-player';
import { prefix } from '@/config/global';
import type { IStorePlayer } from '@/config/player';
import { t } from '@/locales';
import { useMusicPlayerStore, usePlayerStore } from '@/store';
import type { IVideoProcess } from '@/types/player';
import { bridge } from '@/utils/bridge';

import LHeader from './components/Header.vue';

const storePlayer = usePlayerStore();
const musicPlayer = useMusicPlayerStore();

const componentMap = {
  film: defineAsyncComponent(() => import('./components/AsideFilm.vue')),
  live: defineAsyncComponent(() => import('./components/AsideLive.vue')),
  parse: defineAsyncComponent(() => import('./components/AsideParse.vue')),
};

const playerRef = useTemplateRef<MultiPlayerInstance | null>('playerRef');
const currentAsideComponent = shallowRef(componentMap[storePlayer.type]);

const playerFormData = ref<IMultiPlayerOptions>({
  url: '',
  autoplay: true,
  next: false,
  quality: [],
  isLive: false,
  headers: {},
  type: 'auto',
  startTime: 0,
  container: 'play-mse',
});
const processFormData = ref<IVideoProcess>({
  currentTime: 0,
  duration: 0,
});
const headerFormData = ref({
  browse: false,
});
const playerStoreFormData = computed<IStorePlayer>(() => storePlayer.$state);

const active = ref({
  aside: false,
  headerPin: false,
});

// ===== 本地媒体库旁挂字幕探测（srt/ass）：按视频路径查找同名文件，命中注入 artplayer =====
const LOCAL_SUB_EXTS = ['srt', 'ass'] as const;
const localSubCache = new Map<string, string>(); // videoUrl → subtitleUrl | ''

const localFilePathOf = (url?: string): string => {
  if (!url) return '';
  try {
    return new URL(url, window.location.origin).searchParams.get('path') ?? '';
  } catch {
    return '';
  }
};

const injectLocalSubtitle = (subUrl: string, ext: 'srt' | 'ass', retries = 3): void => {
  const ins = playerRef.value?.instance?.();
  if (ins?.subtitle?.switch) {
    try {
      ins.subtitle.switch(subUrl, { type: ext });
    } catch {
      // 注入失败不影响播放
    }
    return;
  }
  // MultiPlayer 实例尚未就绪：延迟重试（换集/首集加载时常见）
  if (retries > 0) {
    setTimeout(injectLocalSubtitle, 500, subUrl, ext, retries - 1);
  }
};

const probeLocalSubtitle = async (videoUrl: string): Promise<void> => {
  const extra = storePlayer.data?.extra?.active;
  if (!extra?.local) return;
  const cached = localSubCache.get(videoUrl);
  if (cached !== undefined) {
    if (cached) injectLocalSubtitle(cached, cached.endsWith('.ass') ? 'ass' : 'srt');
    return;
  }
  localSubCache.set(videoUrl, '');
  const filePath = localFilePathOf(videoUrl);
  if (!filePath) return;
  const base = filePath.replace(/\.[^.\\/]+$/, '');
  for (const ext of LOCAL_SUB_EXTS) {
    const subUrl = `${PREFIX_API}/v1/file/stream?path=${encodeURIComponent(`${base}.${ext}`)}`;
    try {
      const resp = await fetch(subUrl, { headers: { Range: 'bytes=0-1' } });
      if (!resp.ok) continue;
      localSubCache.set(videoUrl, subUrl);
      injectLocalSubtitle(subUrl, ext);
      return;
    } catch {
      continue;
    }
  }
};

let lastProbedUrl = '';
watch(
  () => playerFormData.value.url,
  (url) => {
    if (!url || url === lastProbedUrl) return;
    lastProbedUrl = url;
    void probeLocalSubtitle(url);
  },
);

const title = computed(() => {
  const type = storePlayer.type;
  const info = storePlayer.data.info;

  return (type === 'film' ? info.vod_name : info.name) || APP_NAME;
});

watch(
  () => storePlayer.setting.skipAd,
  (val) => {
    const watchTime = processFormData.value.currentTime;
    handlePlayerCreate({ ...playerFormData.value, skipAd: val, startTime: watchTime }, 'new');
  },
);

onMounted(() => {
  // 进入视频播放页即停止音乐播放（避免音乐与视频声音叠加）
  musicPlayer.stop();
  setup();
});
onUnmounted(() => dispose());

const setup = () => {
  bridge.on(IPC_CHANNEL.WINDOW_DESTROY, () => {
    storePlayer.updateConfig({ status: false });
    if (bridge.isElectron) {
      window.electron.ipcRenderer.send(IPC_CHANNEL.WINDOW_DESTROY_RELAY);
    }
  });

  bridge.on(IPC_CHANNEL.MEDIA_PAUSE, (_event, status) => {
    status === true ? playerRef.value?.pause() : playerRef.value?.play();
  });

  bridge.on(IPC_CHANNEL.MEDIA_BROWSE, (_event, status) => {
    if (headerFormData.value.browse) {
      if (status) {
        if (bridge.isElectron) {
          window.electron.ipcRenderer.invoke(IPC_CHANNEL.WINDOW_HIDE, WINDOW_NAME.PLAYER);
        }
        playerRef.value?.pause();
      } else {
        if (bridge.isElectron) {
          window.electron.ipcRenderer.invoke(IPC_CHANNEL.WINDOW_SHOW, WINDOW_NAME.PLAYER);
        }
        playerRef.value?.play();
      }
    }
  });

  document.title = `${APP_NAME}(${t('pages.player.title')})`;
};

const dispose = () => {
  storePlayer.updateConfig({ status: false });
};

const toggleAside = () => {
  active.value.aside = !active.value.aside;
};

const handleBrowse = (val: boolean) => {
  headerFormData.value.browse = val;
};

const handleUrlAdRemove = (url: string, remove: boolean = false): string => {
  if (!url.startsWith('http')) return url;

  if (remove && !url.startsWith(SYSTEM_M3U8_AD_REMOVE_API)) {
    return `${SYSTEM_M3U8_AD_REMOVE_API}?url=${encodeURIComponent(url)}`;
  }
  if (!remove && url.startsWith(SYSTEM_M3U8_AD_REMOVE_API)) {
    return decodeURIComponent(url.replace(`${SYSTEM_M3U8_AD_REMOVE_API}?url=`, ''));
  }

  return url;
};

const onTimeUpdate = (time: IVideoProcess) => (processFormData.value = time);

const updateConf = (item: IStorePlayer) => storePlayer.updateConfig(item);

const updateBarrage = (item: IBarrageResult) => {
  setTimeout(() => {
    playerRef.value?.barrage(item.list, item.id);
  }, 0);
};

const handlePlayerCreate = async (
  item: IMultiPlayerOptions & { skipAd?: boolean },
  mode: 'switch' | 'new' = 'switch',
) => {
  const player = storePlayer.player;

  if (player.type === 'custom') {
    // 携带分辨率链返回的 headers（Referer/UA 等），供 mpv 等外置播放器注入请求头
    bridge.callPlayer(player.external, item.url, item.headers);
  } else if (player.type === PLAYER_TYPE.MPV) {
    // 启动/加载失败（mpv 缺失、URL 打不开、超时）时明确提示，避免"打不开"静默黑屏
    const ok = await bridge.mpvControl('play', { url: item.url, headers: item.headers, isLive: item.isLive });
    if (!ok) MessagePlugin.error(t('common.playError'));
  } else {
    const finalItem: IMultiPlayerOptions = {
      ...item,
      url: handleUrlAdRemove(item.url, item.skipAd),
      quality:
        isArray(item.quality) && !isArrayEmpty(item.quality)
          ? item.quality.map((q) => ({ name: q.name, url: handleUrlAdRemove(q.url, item.skipAd) }))
          : [],
    };
    playerFormData.value = merge(playerFormData.value, finalItem);
    // custom/mpv 已在上方分支处理，此处仅剩 xgplayer/artplayer
    await playerRef.value?.create(playerFormData.value, player.type as IMultiPlayerType, mode);
  }
};

const handlePlayerPause = () => playerRef.value?.pause();

const handlePlayerSeek = (time: number) => playerRef.value?.seek(time);
</script>
<style lang="less" scoped>
@import '@/style/player.less';
</style>
