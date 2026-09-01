<template>
  <div class="tv-list">
    <div class="tv-toolbar">
      <div v-focusable="{ id: 'btn-source' }" class="tv-chip tv-chip--source" @click="showSource = true">
        <t-icon name="swap" />
        <span>{{ sourceName }}</span>
      </div>

      <template v-if="folderStack.length">
        <div v-focusable="{ id: 'btn-folder-up' }" class="tv-chip" @click="folderUp">
          <t-icon name="chevron-left" />
          <span>{{ t('common.back') }}</span>
        </div>
        <div class="tv-folder-path">{{ folderPathText }}</div>
      </template>

      <div
        v-for="cls in classes"
        v-else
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
import type { TvKeyEvent } from '@/tv/keymap';
import { defaultTvKeyHandler, focusTo, setTvKeyHandler } from '@/tv/keymap';
import { searchCandidates } from '@/tv/pinyin';
import { useTvOverlay } from '@/tv/useTvOverlay';
import type { TvCmsClass, TvFilmItem } from '@/types/tv';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const tvStore = getTvStore();

const sourceName = computed(() => tvStore.sourceName || t('nav.film'));

const classes = ref<TvCmsClass[]>([]);
const activeClass = ref('');
const items = ref<TvFilmItem[]>([]);
const page = ref(1);
const pagecount = ref(1);
const loading = ref(false);
const keyword = ref('');
const showSource = ref(false);
const showKeyboard = ref(false);
/** 文件夹目录导航栈（本地/WebDAV/SMB 源），栈顶为当前目录 vod_id */
const folderStack = ref<TvFilmItem[]>([]);

const folderPathText = computed(() => folderStack.value.map((f) => f.name).join(' / '));

/** 导航语义分类 → 站点分类名关键词 */
const CATEGORY_KEYWORDS: Record<string, string[]> = {
  'cat-movie': ['电影'],
  'cat-tv': ['剧集', '电视剧'],
  'cat-variety': ['综艺'],
  'cat-anime': ['动漫'],
};

const matchClass = (categories: TvCmsClass[]): string => {
  const navCategory = (route.query.category as string) || 'cat-movie';
  const keywords = CATEGORY_KEYWORDS[navCategory] || [];
  const hit = categories.find((c) => keywords.some((k) => c.type_name.includes(k)));
  return hit?.type_id ?? categories[0]?.type_id ?? '';
};

const goDetail = (item: TvFilmItem): void => {
  // 文件夹条目：进入目录导航（T5 本地/WebDAV/SMB 源）
  if (item.tag === 'folder') {
    enterFolder(item);
    return;
  }
  router.push(`/tv/film/detail?id=${item.id}&uuid=${tvStore.uuid}&from=${route.query.category || 'cat-movie'}`);
};

/** 进入子目录：压栈并重新加载该目录内容 */
const enterFolder = async (item: TvFilmItem): Promise<void> => {
  folderStack.value.push(item);
  keyword.value = '';
  page.value = 1;
  await load();
  requestAnimationFrame(() => {
    if (items.value.length) focusTo('item-0');
    else focusTo('btn-folder-up');
  });
};

/** 返回上级目录：弹栈并重新加载；栈空时回到分类首页 */
const folderUp = async (): Promise<void> => {
  folderStack.value.pop();
  keyword.value = '';
  page.value = 1;
  await load();
  requestAnimationFrame(() => {
    if (folderStack.value.length) {
      focusTo('btn-folder-up');
    } else if (items.value.length) {
      focusTo('item-0');
    } else {
      focusTo(`cls-${activeClass.value}` || 'btn-source');
    }
  });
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
    } else {
      // 目录导航优先：栈顶为当前文件夹，否则走分类/首页
      const folder = folderStack.value.at(-1)?.id;
      if (folder) {
        resp = await fetchCmsCategory({ uuid, tid: folder, page: page.value });
      } else if (activeClass.value) {
        resp = await fetchCmsCategory({ uuid, tid: activeClass.value, page: page.value });
      } else {
        resp = await fetchCmsHomeVod({ uuid });
      }
    }
    const list = resp?.list ?? [];
    items.value = list.map((item: any) => ({
      id: String(item.vod_id ?? ''),
      name: item.vod_name ?? '',
      cover: item.vod_pic ?? '',
      remarks: item.vod_remarks ?? '',
      tag: item.vod_tag ?? '',
    }));
    pagecount.value = Number(resp?.pagecount) || 1;
  } catch {
    items.value = [];
    pagecount.value = 1;
  } finally {
    loading.value = false;
    requestAnimationFrame(() => {
      if (items.value.length) focusTo('item-0');
      else focusTo(folderStack.value.length ? 'btn-folder-up' : `cls-${activeClass.value}` || 'btn-source');
    });
  }
};

const selectClass = (cls: TvCmsClass): void => {
  activeClass.value = cls.type_id;
  folderStack.value = [];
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
  // 拼音直搜兜底：与首页一致，纯拼音输入时先本地转中文，避免把拼音原文发给只支持中文匹配的源站
  const kw = value.trim();
  keyword.value = /^[a-z0-9 ]+$/i.test(kw) ? searchCandidates(kw, 1)[0] || kw : kw;
  page.value = 1;
  load();
};

const changeSource = async (site: { id: string; name: string }): Promise<void> => {
  showSource.value = false;
  await tvStore.setActive(site.id, site.name);
  page.value = 1;
  keyword.value = '';
  folderStack.value = [];
  await loadClasses();
  await load();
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

/** 遥控器 back：目录栈非空时返回上级目录，否则交给默认处理器（路由后退） */
const handleTvKey = (event: TvKeyEvent, raw: KeyboardEvent): void => {
  if (event === 'back' && folderStack.value.length && !showSource.value && !showKeyboard.value) {
    raw.preventDefault();
    folderUp();
    return;
  }
  defaultTvKeyHandler(event, raw);
};

let restoreHandler: (() => void) | null = null;

onMounted(async () => {
  restoreHandler = setTvKeyHandler(handleTvKey);
  await tvStore.ensureSites();
  await loadClasses();
  await load();
});

onBeforeUnmount(() => {
  restoreHandler?.();
});
</script>
