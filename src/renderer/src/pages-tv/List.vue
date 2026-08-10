<template>
  <div class="tv-list">
    <h1 class="tv-title">{{ title }}</h1>
    <div class="tv-grid">
      <div
        v-for="(item, idx) in items"
        :key="item.id"
        v-focusable="{ id: `item-${idx}` }"
        class="tv-card tv-card--poster"
        @click="goDetail(item.id)"
      >
        <div class="tv-card__poster">
          <img v-if="item.cover" :src="item.cover" :alt="item.name" />
          <t-icon v-else name="image" class="tv-card__placeholder" />
        </div>
        <span class="tv-card__label">{{ item.name }}</span>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { fetchCmsHome, fetchSiteActive } from '@/api/film';
import { focusTo } from '@/tv/keymap';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();

interface FilmItem {
  id: string;
  name: string;
  cover?: string;
}

const title = ref('');
const items = ref<FilmItem[]>([]);

const goDetail = (id: string): void => {
  router.push(`/tv/film/detail?id=${id}`);
};

onMounted(async () => {
  const categoryId = (route.query.category as string) || 'cat-movie';
  title.value = t(`pages.film.${categoryId}`);

  try {
    // 先获取默认影视站点 uuid（fetchCmsHome 必需参数，缺失会 400）
    let uuid = '';
    try {
      const siteResp = await fetchSiteActive();
      uuid = siteResp?.default?.id ?? siteResp?.list?.[0]?.id ?? '';
    } catch {
      // 站点获取失败时留空 uuid
    }

    if (!uuid) return;

    const resp = await fetchCmsHome({ uuid });
    const list = resp?.list ?? [];
    items.value = list.map((item: any) => ({
      id: String(item.vod_id ?? ''),
      name: item.vod_name ?? '',
      cover: item.vod_pic ?? '',
    }));
  } catch {
    // 加载失败留空列表
  }

  // 延迟一帧后聚焦首个卡片，等 DOM 渲染完
  requestAnimationFrame(() => {
    focusTo('item-0');
  });
});
</script>
<style lang="less" scoped>
.tv-list {
  padding: var(--tv-spacing-xl);
}

.tv-title {
  margin-bottom: var(--tv-spacing-lg);
  color: var(--tv-text-primary);
  font-size: var(--tv-font-title);
}

.tv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--tv-spacing-lg);
}
</style>
