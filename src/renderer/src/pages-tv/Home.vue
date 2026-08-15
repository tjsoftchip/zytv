<template>
  <div class="tv-home">
    <div class="tv-toolbar">
      <div v-focusable="{ id: 'btn-source' }" class="tv-chip tv-chip--source" @click="showSource = true">
        <t-icon name="swap" />
        <span>{{ activeSourceName }}</span>
        <t-icon name="chevron-down" />
      </div>

      <div v-focusable="{ id: 'btn-search' }" class="tv-chip tv-chip--source" @click="openSearch">
        <t-icon name="search" />
        <span v-if="keyword">{{ t('pages.film.searchPlaceholder') }}：{{ keyword }}</span>
        <span v-else>{{ t('pages.film.searchPlaceholder') }}</span>
      </div>

      <div v-if="keyword" v-focusable="{ id: 'btn-clear-search' }" class="tv-chip tv-chip--source" @click="clearSearch">
        <t-icon name="close" />
        <span>{{ t('common.clear') }}</span>
      </div>
    </div>

    <div v-if="loading" class="tv-empty">加载中…</div>

    <div v-else-if="!items.length" class="tv-empty">{{ t('common.empty') }}</div>

    <template v-else>
      <div class="tv-poster-grid">
        <div
          v-for="(item, idx) in items"
          :key="`${item.id}-${page}`"
          v-focusable="{ id: `item-${idx}` }"
          class="tv-poster"
          @click="goDetail(item)"
        >
          <div class="tv-poster__thumb">
            <img v-if="item.cover" :src="item.cover" :alt="item.name" loading="lazy" />
            <t-icon v-else name="image" style="font-size: 56px; color: var(--tv-text-secondary)" />
            <span v-if="item.remarks" class="tv-poster__badge">{{ item.remarks }}</span>
          </div>
          <div class="tv-poster__name">{{ item.name }}</div>
        </div>
      </div>

      <div v-if="isSearching" class="tv-pagination">
        <div
          v-focusable="{ id: 'btn-prev' }"
          class="tv-page-btn"
          :class="[{ 'is-disabled': page <= 1 }]"
          @click="changePage(page - 1)"
        >
          <t-icon name="chevron-left" />
          <span>{{ t('common.prev') }}</span>
        </div>
        <div class="tv-pagination__info">{{ page }} / {{ pagecount || 1 }}</div>
        <div
          v-focusable="{ id: 'btn-next' }"
          class="tv-page-btn"
          :class="[{ 'is-disabled': page >= pagecount }]"
          @click="changePage(page + 1)"
        >
          <span>{{ t('common.next') }}</span>
          <t-icon name="chevron-right" />
        </div>
      </div>
    </template>

    <!-- 源切换浮层 -->
    <div v-if="showSource" class="tv-overlay">
      <div class="tv-overlay__panel">
        <div class="tv-subtitle">{{ t('common.select') }} · {{ activeSourceName }}</div>
        <div class="tv-source-panel">
          <div
            v-for="(site, idx) in sources"
            :key="site.id"
            v-focusable="{ id: `src-${idx}` }"
            class="tv-source-item"
            :class="[{ 'is-active': site.id === activeSource?.id }]"
            @click="changeSource(site)"
          >
            {{ site.name }}
          </div>
        </div>
      </div>
    </div>

    <!-- 搜索软键盘 -->
    <tv-soft-keyboard
      v-model:visible="showKeyboard"
      mode="text"
      :initial="keyword"
      :suggest-api="searchSuggest"
      @input="keyword = $event"
      @confirm="onSearchConfirm"
    />
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchCmsHomeVod, fetchCmsSearch, fetchSiteActive } from '@/api/film';
import { focusTo } from '@/tv/keymap';
import { seedPinyinNames } from '@/tv/pinyin';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

interface SiteItem {
  id: string;
  name: string;
}

interface FilmItem {
  id: string;
  name: string;
  cover?: string;
  remarks?: string;
}

const { t } = useI18n();
const router = useRouter();

const sources = ref<SiteItem[]>([]);
const activeSource = ref<SiteItem | null>(null);
const items = ref<FilmItem[]>([]);
const keyword = ref('');
const page = ref(1);
const pagecount = ref(1);
const loading = ref(false);
const showSource = ref(false);
const showKeyboard = ref(false);

const activeSourceName = computed(() => activeSource.value?.name || t('nav.film'));
const isSearching = computed(() => keyword.value.trim().length > 0);

const goDetail = (item: FilmItem): void => {
  router.push(`/tv/film/detail?id=${item.id}&uuid=${activeSource.value?.id ?? ''}&from=cat-movie`);
};

const openSearch = (): void => {
  showKeyboard.value = true;
};

const onSearchConfirm = (value: string): void => {
  showKeyboard.value = false;
  keyword.value = value.trim();
  page.value = 1;
  load();
};

/** 平台动态搜索推荐：输入首字母/关键词时返回匹配片名列表（TVBox 同款实时推荐） */
const searchSuggest = async (q: string): Promise<string[]> => {
  const uuid = activeSource.value?.id;
  const wd = (q || '').trim();
  if (!uuid || !wd) return [];
  try {
    const resp = await fetchCmsSearch({ uuid, wd, page: 1 });
    return (resp?.list ?? [])
      .map((item: any) => String(item.vod_name ?? '').trim())
      .filter((name: string) => name.length > 0);
  } catch {
    return [];
  }
};

const clearSearch = (): void => {
  keyword.value = '';
  page.value = 1;
  load();
};

const changePage = (next: number): void => {
  if (next < 1 || (pagecount.value && next > pagecount.value)) return;
  page.value = next;
  load();
};

const loadSources = async (): Promise<void> => {
  try {
    const resp = await fetchSiteActive();
    const list = (resp?.list ?? []).map((item: any) => ({ id: item.id ?? '', name: item.name ?? '' }));
    sources.value = list;
    const defaultSite = resp?.default?.id ? resp.default : (list?.[0] ?? null);
    activeSource.value = defaultSite ? { id: defaultSite.id, name: defaultSite.name ?? '' } : null;
  } catch {
    sources.value = [];
  }
};

const load = async (): Promise<void> => {
  const uuid = activeSource.value?.id;
  if (!uuid) return;
  loading.value = true;
  try {
    let resp: any;
    if (isSearching.value) {
      resp = await fetchCmsSearch({ uuid, wd: keyword.value.trim(), page: page.value });
    } else {
      resp = await fetchCmsHomeVod({ uuid });
    }
    const list = resp?.list ?? [];
    items.value = list.map((item: any) => ({
      id: String(item.vod_id ?? ''),
      name: item.vod_name ?? '',
      cover: item.vod_pic ?? '',
      remarks: item.vod_remarks ?? '',
    }));
    pagecount.value = Number(resp?.pagecount) || 1;
    // 热播/搜索结果注入拼音候选词表，让首字母缩写也能命中新片
    seedPinyinNames(items.value.map((i) => i.name));
  } catch {
    items.value = [];
    pagecount.value = 1;
  } finally {
    loading.value = false;
    requestAnimationFrame(() => {
      if (items.value.length) focusTo('item-0');
      else focusTo('btn-source');
    });
  }
};

const changeSource = (site: SiteItem): void => {
  showSource.value = false;
  activeSource.value = site;
  keyword.value = '';
  page.value = 1;
  load();
};

// 打开源选择浮层时进入浮层焦点；关闭时回到源按钮
watch(
  () => showSource.value,
  (visible) => {
    requestAnimationFrame(() => {
      if (visible) focusTo('src-0');
      else focusTo('btn-source');
    });
  },
);

const onOverlayBack = (): void => {
  showSource.value = false;
};

watch(
  () => showKeyboard.value,
  (visible) => {
    if (!visible) requestAnimationFrame(() => focusTo('btn-search'));
  },
);

onMounted(async () => {
  await loadSources();
  await load();
  window.addEventListener('tv:overlay-back', onOverlayBack);
});

onBeforeUnmount(() => {
  window.removeEventListener('tv:overlay-back', onOverlayBack);
});
</script>
