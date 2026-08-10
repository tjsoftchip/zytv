<template>
  <div class="tv-film">
    <h1 class="tv-title">{{ t('nav.film') }}</h1>
    <div class="tv-grid">
      <div
        v-for="item in categories"
        :key="item.id"
        v-focusable="{ id: item.id }"
        class="tv-card tv-card--category"
        @click="goList(item.id)"
      >
        <t-icon :name="item.icon" class="tv-card__icon" />
        <span class="tv-card__label">{{ t(item.label) }}</span>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { focusTo } from '@/tv/keymap';

const { t } = useI18n();
const router = useRouter();

interface Category {
  id: string;
  label: string;
  icon: string;
}

const categories: Category[] = [
  { id: 'cat-movie', label: 'pages.film.category.movie', icon: 'video' },
  { id: 'cat-tv', label: 'pages.film.category.tv', icon: 'tv' },
  { id: 'cat-variety', label: 'pages.film.category.variety', icon: 'star' },
  { id: 'cat-anime', label: 'pages.film.category.anime', icon: 'heart' },
];

const goList = (categoryId: string): void => {
  router.push(`/tv/film/list?category=${categoryId}`);
};

onMounted(() => {
  focusTo('cat-movie');
});
</script>
<style lang="less" scoped>
.tv-film {
  padding: var(--tv-spacing-xl);
}

.tv-title {
  margin-bottom: var(--tv-spacing-lg);
  color: var(--tv-text-primary);
  font-size: var(--tv-font-title);
}

.tv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: var(--tv-spacing-lg);
}
</style>
