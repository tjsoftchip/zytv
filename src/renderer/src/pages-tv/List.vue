<template>
  <div class="tv-list">
    <h1 class="tv-title">{{ title }}</h1>

    <div class="tv-search">
      <div
        v-focusable="{ id: 'search-input' }"
        class="tv-card tv-card--input"
        contenteditable
        @input="onSearchInput"
        @keydown="onSearchKey"
      >
        <span v-if="!searchValue" class="tv-card__placeholder">{{ t('pages.film.searchPlaceholder') }}</span>
        {{ searchValue }}
      </div>
      <div v-focusable="{ id: 'btn-search' }" class="tv-card tv-card--action" @click="doSearch">
        <t-icon name="search" class="tv-card__icon" />
        <span class="tv-card__label">{{ t('common.confirm') }}</span>
      </div>
    </div>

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
    <p v-if="!items.length && !loading" class="tv-empty">{{ t('common.empty') }}</p>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { fetchCmsHome, fetchCmsSearch, fetchSiteActive } from '@/api/film';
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
const searchValue = ref('');
const loading = ref(false);

/** 缓存默认站点 uuid，避免每次请求都重新获取 */
let cachedUuid = '';

const getUuid = async (): Promise<string> => {
  if (cachedUuid) return cachedUuid;
  try {
    const siteResp = await fetchSiteActive();
    cachedUuid = siteResp?.default?.id ?? siteResp?.list?.[0]?.id ?? '';
  } catch {
    cachedUuid = '';
  }
  return cachedUuid;
};

const goDetail = (id: string): void => {
  router.push(`/tv/film/detail?id=${id}`);
};

const onSearchInput = (event: Event): void => {
  searchValue.value = (event.target as HTMLElement).textContent || '';
};

const onSearchKey = (event: KeyboardEvent): void => {
  // 输入框内 Enter 触发搜索；方向键交给全局 keymap（输入态自动跳过）
  if (event.key === 'Enter') {
    event.preventDefault();
    doSearch();
  }
};

const doSearch = async (): Promise<void> => {
  const wd = searchValue.value.trim();
  const uuid = await getUuid();
  if (!uuid) return;

  loading.value = true;
  try {
    let resp;
    if (wd) {
      resp = await fetchCmsSearch({ uuid, wd });
    } else {
      resp = await fetchCmsHome({ uuid });
    }
    const list = resp?.list ?? [];
    items.value = list.map((item: any) => ({
      id: String(item.vod_id ?? ''),
      name: item.vod_name ?? '',
      cover: item.vod_pic ?? '',
    }));
  } catch {
    items.value = [];
  } finally {
    loading.value = false;
    requestAnimationFrame(() => {
      focusTo('item-0');
    });
  }
};

onMounted(async () => {
  const categoryId = (route.query.category as string) || 'cat-movie';
  title.value = t(`pages.film.category.${categoryId}`);
  await doSearch();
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

.tv-search {
  display: flex;
  gap: var(--tv-spacing-md);
  margin-bottom: var(--tv-spacing-lg);
}

.tv-card--input {
  flex: 1;
  min-height: 80px;
  align-items: flex-start;
  text-align: left;
  font-size: var(--tv-font-body);
  color: var(--tv-text-primary);
}

.tv-card--input .tv-card__placeholder {
  color: var(--tv-text-secondary);
  opacity: 0.5;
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
