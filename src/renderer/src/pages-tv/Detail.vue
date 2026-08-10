<template>
  <div class="tv-detail">
    <div class="tv-detail__header">
      <div v-focusable="{ id: 'btn-back' }" class="tv-card tv-card--action" @click="goBack">
        <t-icon name="chevron-left" class="tv-card__icon" />
        <span class="tv-card__label">{{ t('common.back') }}</span>
      </div>
    </div>

    <div class="tv-detail__body">
      <h1 class="tv-title">{{ detail.name }}</h1>
      <p class="tv-detail__meta">{{ detail.year }} · {{ detail.area }} · {{ detail.type }}</p>
      <p class="tv-detail__brief">{{ detail.brief }}</p>

      <h2 class="tv-subtitle">{{ t('pages.film.episodes') }}</h2>
      <div class="tv-grid tv-grid--episode">
        <div
          v-for="(ep, idx) in episodes"
          :key="ep.url"
          v-focusable="{ id: `ep-${idx}` }"
          class="tv-card tv-card--episode"
          @click="play(ep.url)"
        >
          <span class="tv-card__label">{{ ep.name }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { fetchCmsDetail } from '@/api/film';
import { focusTo } from '@/tv/keymap';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();

interface Episode {
  name: string;
  url: string;
}

interface Detail {
  name: string;
  year: string;
  area: string;
  type: string;
  brief: string;
}

const detail = ref<Detail>({
  name: '',
  year: '',
  area: '',
  type: '',
  brief: '',
});
const episodes = ref<Episode[]>([]);

const goBack = (): void => {
  router.back();
};

const play = (url: string): void => {
  router.push(`/tv/player?url=${encodeURIComponent(url)}`);
};

onMounted(async () => {
  const id = route.query.id as string;
  const uuid = route.query.uuid as string;
  if (!id) return;

  try {
    // cms/detail 需要 uuid（站点）+ ids（影片）两个必填参数
    // 返回结构 { page, pagecount, total, list: [video] }（axios transform 已解包 code/data）
    const resp = await fetchCmsDetail({ uuid, ids: id });
    const data = resp?.list?.[0] ?? resp?.data ?? {};
    detail.value = {
      name: data.vod_name ?? '',
      year: data.vod_year ?? '',
      area: data.vod_area ?? '',
      type: data.vod_class ?? '',
      brief: data.vod_blurb ?? data.vod_content ?? '',
    };
    const raw = data.vod_play_url ?? '';
    episodes.value = raw
      .split('#')
      .filter(Boolean)
      .map((item: string) => {
        const [name, url] = item.split('$');
        return { name: name ?? '', url: url ?? '' };
      });
  } catch {
    // 加载失败留空
  }

  requestAnimationFrame(() => {
    focusTo('btn-back');
  });
});
</script>
<style lang="less" scoped>
.tv-detail {
  padding: var(--tv-spacing-xl);
}

.tv-detail__header {
  margin-bottom: var(--tv-spacing-lg);
}

.tv-detail__body {
  max-width: 1200px;
}

.tv-title {
  margin-bottom: var(--tv-spacing-sm);
  color: var(--tv-text-primary);
  font-size: var(--tv-font-title);
}

.tv-subtitle {
  margin-top: var(--tv-spacing-lg);
  margin-bottom: var(--tv-spacing-sm);
  color: var(--tv-text-primary);
  font-size: var(--tv-font-subtitle);
}

.tv-detail__meta {
  margin-bottom: var(--tv-spacing-sm);
  color: var(--tv-text-secondary);
  font-size: var(--tv-font-body);
}

.tv-detail__brief {
  margin-bottom: var(--tv-spacing-lg);
  color: var(--tv-text-secondary);
  font-size: var(--tv-font-body);
  line-height: 1.6;
}

.tv-grid--episode {
  /* tvbox 风格：紧凑多列小方块，每行显示更多集数 */
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: var(--tv-spacing-sm);
}
</style>
