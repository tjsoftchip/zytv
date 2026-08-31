<template>
  <div class="tv-history">
    <div class="tv-toolbar">
      <div class="tv-chip tv-chip--title">
        <t-icon name="history" />
        <span>{{ t('pages.moment.history.title') }}</span>
      </div>

      <div
        v-focusable="{ id: 'btn-clear' }"
        class="tv-chip"
        :class="[{ 'is-disabled': !items.length }]"
        @click="clearAll"
      >
        <t-icon name="clear" />
        <span>{{ confirmClear ? t('common.confirm') : t('common.clear') }}</span>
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
import { getTvStore } from '@/store';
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
  /** 记忆的线路（vod_play_from），影视续播时恢复到对应通道 */
  siteSource?: string;
  /** 关联站点信息（历史接口返回，含站点 id） */
  relateSite?: { id?: string; key?: string; name?: string };
}

const router = useRouter();
const { t } = useI18n();
const tvStore = getTvStore();

const items = ref<HistoryItem[]>([]);
const loading = ref(true);

/** 清空两步确认态：第一次点击进入待确认（3s 超时还原），再点执行 */
const confirmClear = ref(false);
let confirmTimer: number | undefined;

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

const play = async (item: HistoryItem): Promise<void> => {
  // 影视记录 → 详情页续播；直播/解析记录 → 用 videoIndex 里的地址直接播
  if (item.type === 1) {
    await tvStore.ensureSites();
    // cms/detail 的 uuid 参数要求站点 id（relateId 存的是站点 key）：
    // 优先用历史接口带的 relateSite.id，缺失时用 key 在站点列表里反查
    const uuid = item.relateSite?.id || tvStore.sources.find((s) => s.key && s.key === item.relateId)?.id || '';
    const params = new URLSearchParams({ id: item.videoId ?? '', uuid, from: 'history' });
    // 带上记忆的选集与线路，详情页自动回到该集（与桌面端续播行为一致）
    if (item.videoIndex) params.set('index', item.videoIndex);
    if (item.siteSource) params.set('site', item.siteSource);
    router.push(`/tv/film/detail?${params.toString()}`);
    return;
  }
  const link = String(item.videoIndex ?? '').split('$')[1] ?? '';
  if (!link) return;
  const session = {
    uuid: '',
    flag: '',
    flagList: [],
    episodesByFlag: { '': [{ text: item.videoName || t('common.featureFilm'), link }] },
    index: 0,
    name: item.videoName || '',
    type: (item.type === 2 ? 'live' : 'parse') as 'live' | 'parse',
    reverse: false,
  };
  router.push(`/tv/player?data=${buildPlayQuery(session)}`);
};

const resetConfirm = (): void => {
  confirmClear.value = false;
  if (confirmTimer !== undefined) {
    window.clearTimeout(confirmTimer);
    confirmTimer = undefined;
  }
};

const clearAll = async (): Promise<void> => {
  if (!items.value.length) return;
  // 两步确认防误触：清空会删除全部观影记录（与桌面端共用同一数据库）
  if (!confirmClear.value) {
    confirmClear.value = true;
    confirmTimer = window.setTimeout(resetConfirm, 3000);
    requestAnimationFrame(() => focusTo('btn-clear'));
    return;
  }
  resetConfirm();
  try {
    await delHistory({ type: [1, 2, 3] });
    items.value = [];
  } catch {
    // 清空失败保持现状
  }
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
      siteSource: item.siteSource ?? '',
      relateSite: item.relateSite ?? undefined,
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

onMounted(async () => {
  await load();
});

onBeforeUnmount(() => {
  resetConfirm();
});
</script>
