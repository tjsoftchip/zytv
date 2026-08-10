<template>
  <div class="tv-home">
    <h1 class="tv-title">{{ t('nav.home') }}</h1>
    <div class="tv-grid">
      <div
        v-for="item in menuItems"
        :key="item.id"
        v-focusable="{ id: item.id }"
        class="tv-card tv-card--menu"
        @click="goTo(item.path)"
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

interface MenuItem {
  id: string;
  label: string;
  icon: string;
  path: string;
}

const menuItems: MenuItem[] = [
  { id: 'menu-film', label: 'nav.film', icon: 'video', path: '/tv/film' },
  { id: 'menu-live', label: 'nav.live', icon: 'play-circle', path: '/tv/live' },
  { id: 'menu-parse', label: 'nav.parse', icon: 'link', path: '/tv/parse' },
  { id: 'menu-setting', label: 'nav.setting', icon: 'setting', path: '/tv/setting' },
];

const goTo = (path: string): void => {
  router.push(path);
};

onMounted(() => {
  focusTo('menu-film');
});
</script>
<style lang="less" scoped>
.tv-home {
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
