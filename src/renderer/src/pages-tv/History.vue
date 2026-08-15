<template>
  <div class="tv-history">
    <div class="tv-toolbar">
      <div class="tv-chip tv-chip--title">
        <t-icon name="history" />
        <span>{{ t('pages.moment.history.title') }}</span>
      </div>

      <div v-if="items.length" v-focusable="{ id: 'btn-clear' }" class="tv-chip" @click="clearAll">
        <t-icon name="clear" />
        <span>{{ t('common.clear') }}</span>
      </div>
    </div>

    <div v-if="loading" class="tv-empty">{{ t('common.loading') }}</div>
    <div v-else-if="!items.length" class="tv-empty">{{ t('common.empty') }}</div>

    <div v-else class="tv-poster-grid">
      <div
        v-for="(item, idx) in items"
        :key="item.id"
        v-focusable="{ id: `item-${idx}` }"
        class="tv-poster"
        @click="play(item)"
      >
        <div class="tv-poster__thumb">
          <img v-if="item.videoImage" :src="item.videoImage" :alt="item.videoName" loading="lazy" />
          <t-icon v-else name="image" style="font-size: 56px; color: var(--tv-text-secondary)" />
          <span class="tv-poster__badge">{{ typeLabel(item.type) }}</span>
          <span v-if="!item.playEnd && (item.watchTime ?? 0) > 0" class="tv-poster__badge tv-poster__badge--progress">
            {{ formatProgress(item.watchTime ?? 0, item.duration ?? 0) }}
          </span>
        </div>
        <div class="tv-poster__name">{{ item.videoName }}</div>
        <div v-if="item.videoIndex" class="tv-poster__sub">{{ formatIndex(item.videoIndex) }}</div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { delHistory, fetchHistoryPage } from '@/api/moment';
import { focusTo } from '@/tv/keymap';
import { buildPlayQuery } from '@/tv/play';

interface HistoryItem {
  id: string;
  type: 1 | 2 | 3;
  relateId?: string;
  videoId?: string;
  videoImage?: string;
  videoName?: string;
  videoIndex?: string;
  watchTime?: number;
  duration?: number;
  playEnd?: boolean;
}

const router = useRouter();
const { t } = useI18n();

const items = ref<HistoryItem[]>([]);
const loading = ref(true);

const typeLabel = (type: number): string => {
  if (type === 1) return t('pages.film.title');
  if (type === 2) return t('pages.live.title');
  return t('pages.parse.title');
};

const formatIndex = (index: string): string => {
  const [text] = String(index).split('$');
  return text || '';
};

const formatProgress = (watch: number, duration: number): string => {
  if (!Number.isFinite(watch) || !Number.isFinite(duration) || watch <= 0 || duration <= 0) return '0%';
  return `${Math.min(Math.trunc((watch / duration) * 100), 100)}%`;
};

const play = (item: HistoryItem): void => {
  // 影视记录 → 详情页续播；直播/解析记录 → 用 videoIndex 里的地址直接播
  if (item.type === 1) {
    router.push(`/tv/film/detail?id=${item.videoId ?? ''}&uuid=${item.relateId ?? ''}&from=history`);
    return;
  }
  const link = String(item.videoIndex ?? '').split('$')[1] ?? '';
  if (!link) return;
  const session = {
    uuid: '',
    flag: '',
    flagList: [],
    episodesByFlag: { '': [{ text: item.videoName || '正片', link }] },
    index: 0,
    name: item.videoName || '',
    type: (item.type === 2 ? 'live' : 'parse') as 'live' | 'parse',
    reverse: false,
  };
  router.push(`/tv/player?data=${buildPlayQuery(session)}`);
};

const clearAll = async (): Promise<void> => {
  await delHistory({ type: [1, 2, 3] });
  items.value = [];
  requestAnimationFrame(() => focusTo('btn-clear'));
};

const load = async (): Promise<void> => {
  loading.value = true;
  try {
    const resp = await fetchHistoryPage({ pageNum: 1, pageSize: 200, type: [1, 2, 3] });
    items.value = (resp?.list ?? []).map((item: any) => ({
      id: item.id ?? '',
      type: item.type ?? 3,
      relateId: item.relateId ?? '',
      videoId: item.videoId ?? '',
      videoImage: item.videoImage ?? '',
      videoName: item.videoName ?? '',
      videoIndex: item.videoIndex ?? '',
      watchTime: item.watchTime ?? 0,
      duration: item.duration ?? 0,
      playEnd: !!item.playEnd,
    }));
  } catch {
    items.value = [];
  } finally {
    loading.value = false;
    requestAnimationFrame(() => {
      if (items.value.length) focusTo('item-0');
      else focusTo('btn-clear');
    });
  }
};

const onOverlayBack = (): void => {
  // 预留：历史页无浮层，back 由路由层处理
};

onMounted(async () => {
  await load();
  window.addEventListener('tv:overlay-back', onOverlayBack);
});

onBeforeUnmount(() => {
  window.removeEventListener('tv:overlay-back', onOverlayBack);
});
</script>
