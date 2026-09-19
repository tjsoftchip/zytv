<template>
  <div class="tv-subscribe">
    <div class="tv-toolbar">
      <div class="tv-chip tv-chip--title">
        <t-icon name="bell" />
        <span>{{ t('pages.moment.subscribe.title') }}</span>
      </div>
    </div>

    <div v-if="loading" class="tv-empty">{{ t('common.loading') }}</div>
    <div v-else-if="!items.length" class="tv-empty">{{ t('common.empty') }}</div>

    <div v-else class="tv-poster-grid">
      <div
        v-for="(item, idx) in items"
        :key="item.id"
        v-focusable="{ id: `sub-${idx}` }"
        class="tv-poster"
        @click="goDetail(item)"
      >
        <div class="tv-poster__thumb">
          <img
            v-if="item.videoImage"
            :src="proxyPoster(item.videoImage ?? '')"
            :alt="item.videoName ?? ''"
            loading="lazy"
          />
          <t-icon v-else name="image" style="font-size: 56px; color: var(--tv-text-secondary)" />
          <!-- 有更新角标：已知总集数 > 已看集数 -->
          <span v-if="item.totalIndex > item.lastIndex" class="tv-poster__badge tv-poster__badge--progress">
            {{ t('pages.moment.subscribe.newEpisodes', [item.totalIndex - item.lastIndex]) }}
          </span>
        </div>
        <div class="tv-poster__name">{{ item.videoName }}</div>
        <div class="tv-poster__sub">{{ t('pages.moment.subscribe.progress', [item.lastIndex, item.totalIndex]) }}</div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { PREFIX_API } from '@shared/config/env';
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchSubscribePage } from '@/api/moment';
import { getTvStore } from '@/store';
import { focusTo } from '@/tv/keymap';

interface SubscribeItem {
  id: string;
  videoId: string;
  siteSource: string;
  videoName?: string | null;
  videoImage?: string | null;
  lastIndex: number;
  totalIndex: number;
}

const router = useRouter();
const { t } = useI18n();
const tvStore = getTvStore();

const items = ref<SubscribeItem[]>([]);
const loading = ref(true);

/** 豆瓣等图床带 Referer 反盗链，海报统一经主进程图片代理转发（与 TV Detail 一致） */
const proxyPoster = (url?: string | null): string => {
  if (!url || !/^https?:\/\//.test(url)) return url || '';
  return `${PREFIX_API}/v1/file/image?url=${encodeURIComponent(url)}`;
};

const goDetail = async (item: SubscribeItem): Promise<void> => {
  await tvStore.ensureSites();
  // siteSource 存的是站点 key（与桌面详情一致），需反查站点 id 作为 cms/detail 的 uuid
  const uuid = tvStore.sources.find((s) => s.key && s.key === item.siteSource)?.id || item.siteSource;
  router.push(`/tv/film/detail?id=${item.videoId}&uuid=${uuid}`);
};

onMounted(async () => {
  try {
    const resp = await fetchSubscribePage({ pageNum: 1, pageSize: 100 });
    items.value = resp?.data?.list ?? resp?.list ?? [];
  } catch {
    items.value = [];
  } finally {
    loading.value = false;
    requestAnimationFrame(() => focusTo('sub-0'));
  }
});
</script>
