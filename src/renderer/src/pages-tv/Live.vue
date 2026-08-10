<template>
  <div class="tv-live">
    <h1 class="tv-title">{{ t('nav.live') }}</h1>
    <div class="tv-grid">
      <div
        v-for="(item, idx) in channels"
        :key="item.id"
        v-focusable="{ id: `ch-${idx}` }"
        class="tv-card tv-card--channel"
        @click="play(item)"
      >
        <t-icon name="tv" class="tv-card__icon" />
        <span class="tv-card__label">{{ item.name }}</span>
      </div>
    </div>
    <p v-if="!channels.length && !loading" class="tv-empty">{{ t('common.empty') }}</p>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchIptvActive } from '@/api/live';
import { focusTo } from '@/tv/keymap';

const router = useRouter();
const { t } = useI18n();

interface Channel {
  id: string;
  name: string;
  url?: string;
}

const channels = ref<Channel[]>([]);
const loading = ref(true);

const play = (item: Channel): void => {
  const url = item.url || '';
  router.push(`/tv/player?url=${encodeURIComponent(url)}&type=live`);
};

onMounted(async () => {
  try {
    const resp = await fetchIptvActive();
    const list = resp?.list ?? resp ?? [];
    channels.value = list.map((item: any) => ({
      id: String(item.id ?? ''),
      name: item.name ?? item.title ?? '',
      url: item.url ?? item.api ?? '',
    }));
  } catch {
    // 加载失败留空
  } finally {
    loading.value = false;
    requestAnimationFrame(() => {
      focusTo('ch-0');
    });
  }
});
</script>
<style lang="less" scoped>
.tv-live {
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

.tv-empty {
  margin-top: var(--tv-spacing-lg);
  color: var(--tv-text-secondary);
  font-size: var(--tv-font-body);
  text-align: center;
}
</style>
