<template>
  <div class="tv-list">
    <div class="tv-toolbar">
      <div v-focusable="{ id: 'btn-source' }" class="tv-chip tv-chip--source" @click="showSource = true">
        <t-icon name="swap" />
        <span>{{ sourceName }}</span>
      </div>

      <div
        v-for="cls in classes"
        :key="cls.type_id"
        v-focusable="{ id: `cls-${cls.type_id}` }"
        class="tv-chip"
        :class="[{ 'is-active': cls.type_id === activeClass }]"
        @click="selectClass(cls)"
      >
        {{ cls.type_name }}
      </div>

      <div v-focusable="{ id: 'btn-search' }" class="tv-chip tv-chip--source" @click="showKeyboard = true">
        <t-icon name="search" />
        <span>{{ t('pages.film.searchPlaceholder') }}</span>
      </div>
    </div>

    <div v-if="loading" class="tv-empty">{{ t('common.loading') }}</div>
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

      <div class="tv-pagination">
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

    <div v-if="showSource" class="tv-overlay">
      <div class="tv-overlay__panel">
        <div class="tv-subtitle">{{ t('common.select') }} · {{ sourceName }}</div>
        <div class="tv-source-panel">
          <div
            v-for="(site, idx) in tvStore.sources"
            :key="site.id"
            v-focusable="{ id: `src-${idx}` }"
            class="tv-source-item"
            :class="[{ 'is-active': site.id === tvStore.uuid }]"
            @click="changeSource(site)"
          >
            {{ site.name }}
          </div>
        </div>
      </div>
    </div>

    <tv-soft-keyboard
      v-model:visible="showKeyboard"
      mode="text"
      :initial="keyword"
      @input="keyword = $event"
      @confirm="onSearchConfirm"
    />
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { fetchCmsCategory, fetchCmsHome, fetchCmsHomeVod, fetchCmsSearch } from '@/api/film';
import { getTvStore } from '@/store';
import { focusTo } from '@/tv/keymap';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

interface CmsClass {
  type_id: string;
  type_name: string;
}

interface FilmItem {
  id: string;
  name: string;
  cover?: string;
  remarks?: string;
}

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const tvStore = getTvStore();

const sourceName = computed(() => tvStore.sourceName || t('nav.film'));

const classes = ref<CmsClass[]>([]);
const activeClass = ref('');
const items = ref<FilmItem[]>([]);
const page = ref(1);
const pagecount = ref(1);
const loading = ref(false);
const keyword = ref('');
const showSource = ref(false);
const showKeyboard = ref(false);

/** 导航语义分类 → 站点分类名关键词 */
const CATEGORY_KEYWORDS: Record<string, string[]> = {
  'cat-movie': ['电影'],
  'cat-tv': ['剧集', '电视剧'],
  'cat-variety': ['综艺'],
  'cat-anime': ['动漫'],
};

const matchClass = (categories: CmsClass[]): string => {
  const navCategory = (route.query.category as string) || 'cat-movie';
  const keywords = CATEGORY_KEYWORDS[navCategory] || [];
  const hit = categories.find((c) => keywords.some((k) => c.type_name.includes(k)));
  return hit?.type_id ?? categories[0]?.type_id ?? '';
};

const goDetail = (item: FilmItem): void => {
  router.push(`/tv/film/detail?id=${item.id}&uuid=${tvStore.uuid}&from=${route.query.category || 'cat-movie'}`);
};

const loadClasses = async (): Promise<void> => {
  try {
    const resp = await fetchCmsHome({ uuid: tvStore.uuid });
    const list = (resp?.class ?? []).map((c: any) => ({
      type_id: String(c.type_id ?? ''),
      type_name: c.type_name ?? '',
    }));
    classes.value = list;
    activeClass.value = matchClass(list);
  } catch {
    classes.value = [];
  }
};

const load = async (): Promise<void> => {
  const uuid = tvStore.uuid;
  if (!uuid) return;
  loading.value = true;
  try {
    let resp: any;
    const wd = keyword.value.trim();
    if (wd) {
      resp = await fetchCmsSearch({ uuid, wd, page: page.value });
    } else if (activeClass.value) {
      resp = await fetchCmsCategory({ uuid, tid: activeClass.value, page: page.value });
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
  } catch {
    items.value = [];
    pagecount.value = 1;
  } finally {
    loading.value = false;
    requestAnimationFrame(() => {
      if (items.value.length) focusTo('item-0');
      else focusTo(`cls-${activeClass.value}` || 'btn-source');
    });
  }
};

const selectClass = (cls: CmsClass): void => {
  activeClass.value = cls.type_id;
  keyword.value = '';
  page.value = 1;
  load();
};

const changePage = (next: number): void => {
  if (next < 1 || (pagecount.value && next > pagecount.value)) return;
  page.value = next;
  load();
};

const onSearchConfirm = (value: string): void => {
  showKeyboard.value = false;
  keyword.value = value.trim();
  page.value = 1;
  load();
};

const changeSource = async (site: { id: string; name: string }): Promise<void> => {
  showSource.value = false;
  await tvStore.setActive(site.id, site.name);
  page.value = 1;
  keyword.value = '';
  await loadClasses();
  await load();
};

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
  await tvStore.ensureSites();
  await loadClasses();
  await load();
  window.addEventListener('tv:overlay-back', onOverlayBack);
});

onBeforeUnmount(() => {
  window.removeEventListener('tv:overlay-back', onOverlayBack);
});
</script>
