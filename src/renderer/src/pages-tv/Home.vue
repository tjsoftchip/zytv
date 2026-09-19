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

      <!-- 儿童模式状态徽标：开启时展示（不可聚焦，纯状态提示；开关在侧边栏/设置页） -->
      <div v-if="kidsMode" class="tv-chip tv-chip--kids" aria-label="kids-mode-on">
        <t-icon name="shield" />
        <span>{{ t('pages.setting.tv.parental.enabled') }}</span>
      </div>
    </div>

    <!-- 追剧更新横幅：有更新的订阅数 > 0 时展示，点击进订阅管理 -->
    <div
      v-if="subscribeUpdates > 0"
      v-focusable="{ id: 'btn-subscribe-updates' }"
      class="tv-home__subscribe-banner"
      @click="goSubscribe"
    >
      <t-icon name="bell" />
      <span>{{ t('common.subscribeUpdates', { n: subscribeUpdates }) }}</span>
      <t-icon name="chevron-right" />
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
            :class="[{ 'is-active': site.id === tvStore.uuid }]"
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
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchCmsHomeVod, fetchCmsSearch } from '@/api/film';
import { fetchParentalStatus, fetchSubscribeUpdatesCount } from '@/api/moment';
import { getTvStore } from '@/store';
import { focusTo } from '@/tv/keymap';
import { searchCandidates, seedPinyinNames } from '@/tv/pinyin';
import { useTvOverlay } from '@/tv/useTvOverlay';
import type { TvFilmItem } from '@/types/tv';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

interface SiteItem {
  id: string;
  name: string;
}

const { t } = useI18n();
const router = useRouter();
const tvStore = getTvStore();

const items = ref<TvFilmItem[]>([]);
const keyword = ref('');
const page = ref(1);
const pagecount = ref(1);
const loading = ref(false);
const showSource = ref(false);
const showKeyboard = ref(false);

/** 影视源状态统一走 tvStore（与 List/Detail 页共享同一"当前源"） */
const sources = computed<SiteItem[]>(() => tvStore.sources.map((s) => ({ id: s.id, name: s.name })));
const activeSourceName = computed(() => tvStore.sourceName || t('nav.film'));
const isSearching = computed(() => keyword.value.trim().length > 0);

const goDetail = (item: TvFilmItem): void => {
  router.push(`/tv/film/detail?id=${item.id}&uuid=${tvStore.uuid}&from=cat-movie`);
};

const openSearch = (): void => {
  showKeyboard.value = true;
};

const onSearchConfirm = (value: string): void => {
  showKeyboard.value = false;
  // 拼音直搜兜底：软键盘确认键已会补全候选，这里再防一层——纯拼音输入（如词库漏词/候选为空）
  // 时尝试本地转中文，命中则用中文名搜索，避免把拼音原文发给只支持中文匹配的源站
  const kw = value.trim();
  keyword.value = /^[a-z0-9 ]+$/i.test(kw) ? searchCandidates(kw, 1)[0] || kw : kw;
  page.value = 1;
  load();
};

/** 平台动态搜索推荐：输入首字母/关键词时返回匹配片名列表（TVBox 同款实时推荐）。
 * 网络优先：先把拼音转成中文候选，用中文名调源站搜索（多数源站按中文匹配、不支持拼音）；
 * 本地词库只是兜底——转不出中文时（词库不全的新片）才把拼音原文发给源站（部分源站支持拼音索引）。 */
const searchSuggest = async (q: string): Promise<string[]> => {
  const uuid = tvStore.uuid;
  const wd = (q || '').trim();
  if (!uuid || !wd) return [];
  // 拼音 → 中文：取最匹配的一个候选作为源站搜索词（避免单字母误转，如 f → 发）
  const query = wd.length >= 2 ? searchCandidates(wd, 1)[0] : '';
  const finalWd = query || wd;
  try {
    const resp = await fetchCmsSearch({ uuid, wd: finalWd, page: 1 });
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

const load = async (): Promise<void> => {
  const uuid = tvStore.uuid;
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

const changeSource = async (site: SiteItem): Promise<void> => {
  showSource.value = false;
  if (site.id === tvStore.uuid) return;
  await tvStore.setActive(site.id, site.name);
  keyword.value = '';
  page.value = 1;
  load();
};

// 源选择浮层：打开进浮层焦点，关闭回到源按钮，back 统一关闭
useTvOverlay({
  visible: showSource,
  openedId: 'src-0',
  closedId: 'btn-source',
  onClose: () => {
    showSource.value = false;
  },
});

watch(
  () => showKeyboard.value,
  (visible) => {
    if (!visible) requestAnimationFrame(() => focusTo('btn-search'));
  },
);

onMounted(async () => {
  await tvStore.ensureSites();
  await load();
  loadSubscribeUpdates();
  loadKidsMode();
});

/** 儿童模式状态徽标（静默失败不显示；开关在侧边栏/设置页，此处纯展示） */
const kidsMode = ref(false);
const loadKidsMode = async (): Promise<void> => {
  try {
    const resp = await fetchParentalStatus();
    kidsMode.value = !!resp?.data?.enabled;
  } catch {
    kidsMode.value = false;
  }
};

/** 追剧更新横幅：有更新的订阅条数（静默失败不干扰首页） */
const subscribeUpdates = ref(0);
const loadSubscribeUpdates = async (): Promise<void> => {
  try {
    const resp = await fetchSubscribeUpdatesCount();
    subscribeUpdates.value = resp?.data?.count ?? 0;
  } catch {
    subscribeUpdates.value = 0;
  }
};

const goSubscribe = (): void => {
  router.push('/tv/subscribe');
};
</script>
