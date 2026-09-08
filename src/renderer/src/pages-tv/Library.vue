<template>
  <div class="tv-library">
    <div class="tv-toolbar">
      <div v-focusable="{ id: 'btn-source' }" class="tv-chip tv-chip--source" @click="showSource = true">
        <t-icon name="swap" />
        <span>{{ sourceName }}</span>
      </div>

      <!-- 持久化媒体源：选择/新增/删除后扫描走 /v1/library/scan（M1 媒体源管理） -->
      <div v-focusable="{ id: 'btn-msource' }" class="tv-chip" @click="openMSource">
        <t-icon name="server" />
        <span>{{ t('pages.library.mediaSource') }}</span>
      </div>
      <div v-if="activeMediaSource" class="tv-chip tv-chip--source">
        {{ t('pages.library.mediaSource') }} · {{ activeMediaSource.name }}
      </div>

      <div v-focusable="{ id: 'btn-dir' }" class="tv-chip" @click="openDirBrowser">
        <t-icon name="folder" />
        <span>{{ t('pages.library.dirPlaceholder') }}</span>
      </div>
      <div v-if="dir" class="tv-chip tv-chip--source">{{ dir }}</div>

      <div
        v-focusable="{ id: 'btn-scan' }"
        class="tv-chip"
        :class="{ 'is-disabled': !dir && !activeMediaSource }"
        @click="handleScan"
      >
        <t-icon name="cloud-download" />
        <span>{{ t('pages.library.scan') }}</span>
      </div>

      <div v-focusable="{ id: 'btn-force' }" class="tv-chip" :class="[{ 'is-active': force }]" @click="force = !force">
        <t-icon name="refresh" />
        <span>{{ t('pages.library.forceRescan') }}</span>
      </div>

      <div
        v-focusable="{ id: 'btn-kind-movie' }"
        class="tv-chip"
        :class="[{ 'is-active': kindFilter === 'movie' }]"
        @click="toggleKind('movie')"
      >
        <t-icon name="film" />
        <span>{{ t('pages.library.movieKind') }}</span>
      </div>
      <div
        v-focusable="{ id: 'btn-kind-tv' }"
        class="tv-chip"
        :class="[{ 'is-active': kindFilter === 'tv' }]"
        @click="toggleKind('tv')"
      >
        <t-icon name="tv" />
        <span>{{ t('pages.library.tvKind') }}</span>
      </div>

      <div v-focusable="{ id: 'btn-search' }" class="tv-chip" @click="openSearch">
        <t-icon name="search" />
        <span>{{ t('common.search') }}</span>
      </div>
    </div>

    <div v-if="loading" class="tv-empty">{{ t('common.loading') }}</div>
    <div v-else-if="!items.length" class="tv-empty">{{ t('common.empty') }}</div>

    <template v-else>
      <div class="tv-poster-grid">
        <div
          v-for="(item, idx) in items"
          :key="item.id"
          v-focusable="{ id: `item-${idx}` }"
          class="tv-poster"
          @click="goDetail(item)"
        >
          <div class="tv-poster__thumb">
            <img v-if="item.cover" :src="proxyPoster(item.cover)" :alt="item.name" loading="lazy" />
            <t-icon v-else name="image" style="font-size: 56px; color: var(--tv-text-secondary)" />
            <span v-if="item.score" class="tv-poster__badge">{{ item.score }}</span>
            <span v-if="item.kind === 'tv'" class="tv-poster__kind">{{ t('pages.library.tvKind') }}</span>
            <div
              v-focusable="{ id: `item-del-${idx}` }"
              class="tv-poster__del"
              :class="[{ 'is-active': confirmDelId === item.id }]"
              @click.stop="handleDelItem(item)"
            >
              <t-icon :name="confirmDelId === item.id ? 'check' : 'delete'" />
            </div>
            <div v-focusable="{ id: `item-fix-${idx}` }" class="tv-poster__fix" @click.stop="openFixItem(item)">
              <t-icon name="edit-1" />
            </div>
          </div>
          <div class="tv-poster__name">{{ item.name }}</div>
        </div>
      </div>

      <div v-if="!keyword" class="tv-pagination">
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

    <!-- 源选择浮层 -->
    <div v-if="showSource" class="tv-overlay">
      <div class="tv-overlay__panel">
        <div class="tv-subtitle">{{ t('common.select') }} · {{ sourceName }}</div>
        <div class="tv-source-panel">
          <div
            v-for="(site, idx) in sites"
            :key="site.id"
            v-focusable="{ id: `src-${idx}` }"
            class="tv-source-item"
            :class="[{ 'is-active': site.id === activeSiteId }]"
            @click="changeSource(site)"
          >
            {{ site.name }}
          </div>
        </div>
      </div>
    </div>

    <!-- 媒体源管理浮层：列表选中为当前扫描源 / 新增（目录浏览）/ 两步确认删除 -->
    <div v-if="showMSource" class="tv-overlay">
      <div class="tv-overlay__panel">
        <div class="tv-subtitle">{{ t('pages.library.mediaSourceManage') }}</div>
        <div class="tv-source-panel">
          <div v-if="!mediaSources.length" class="tv-empty">{{ t('pages.library.mediaSourceEmpty') }}</div>
          <div
            v-for="(src, sIdx) in mediaSources"
            :key="src.id"
            v-focusable="{ id: `ms-${sIdx}` }"
            class="tv-source-item"
            :class="[{ 'is-active': activeMediaSource?.id === src.id }]"
            @click="selectMSource(src)"
          >
            {{ src.name }} · {{ src.path }}
          </div>
        </div>
        <div class="tv-dir-actions">
          <div v-focusable="{ id: 'ms-add' }" class="tv-chip is-primary" @click="addMSource">
            <t-icon name="plus" />
            <span>{{ t('pages.library.addMediaSource') }}</span>
          </div>
          <div
            v-focusable="{ id: 'ms-del' }"
            class="tv-chip"
            :class="[{ 'is-active': delMSourceConfirm }]"
            @click="delMSource"
          >
            <t-icon :name="delMSourceConfirm ? 'check' : 'delete'" />
            <span>{{
              delMSourceConfirm ? t('pages.library.confirmDelSource') : t('pages.library.delMediaSource')
            }}</span>
          </div>
          <div v-focusable="{ id: 'ms-cancel' }" class="tv-chip" @click="closeMSource">
            <t-icon name="close" />
            <span>{{ t('common.cancel') }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 目录浏览浮层（Kodi 式：列出子目录、进入、选中） -->
    <div v-if="showDirBrowser" class="tv-overlay">
      <div class="tv-overlay__panel tv-dir-panel">
        <div class="tv-subtitle">{{ t('pages.library.selectDir') }}</div>
        <div class="tv-dir-path">{{ dirBrowserPath || '/' }}</div>
        <div class="tv-dir-list">
          <div v-if="dirBrowserPath" v-focusable="{ id: 'dir-up' }" class="tv-source-item" @click="dirBrowserUp">
            <t-icon name="chevron-up" />
            <span>..</span>
          </div>
          <div
            v-for="(dirItem, dIdx) in dirBrowserList"
            :key="dirItem.path"
            v-focusable="{ id: `dir-${dIdx}` }"
            class="tv-source-item"
            @click="dirBrowserEnter(dirItem)"
          >
            <t-icon name="folder" />
            <span>{{ dirItem.name }}</span>
          </div>
        </div>
        <div class="tv-dir-actions">
          <div v-focusable="{ id: 'dir-confirm' }" class="tv-chip is-primary" @click="dirBrowserConfirm">
            <t-icon name="check" />
            <span>{{ t('common.confirm') }}</span>
          </div>
          <div v-focusable="{ id: 'dir-cancel' }" class="tv-chip" @click="closeDirBrowser">
            <t-icon name="close" />
            <span>{{ t('common.cancel') }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 目录/搜索软键盘 -->
    <tv-soft-keyboard
      v-model:visible="showKeyboard"
      mode="text"
      :initial="keyboardInitial"
      :suggest="false"
      @input="onKeyboardInput"
      @confirm="onKeyboardConfirm"
    />
  </div>
</template>
<script setup lang="ts">
import { PREFIX_API } from '@shared/config/env';
import { SITE_TYPE } from '@shared/config/film';
import { isArray, isArrayEmpty } from '@shared/modules/validate';
import type { IModels } from '@shared/types/db';
import { MessagePlugin } from 'tdesign-vue-next';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { delMedia, fetchMediaPage, fetchSiteActive, scanMedia } from '@/api/film';
import {
  addLibrarySource,
  delLibrarySources,
  fetchLibrarySources,
  rescrapeLibraryMedia,
  scanLibrarySource,
} from '@/api/library';
import { getTvStore } from '@/store';
import { focusTo } from '@/tv/keymap';
import { useTvOverlay } from '@/tv/useTvOverlay';
import type { TvFilmItem } from '@/types/tv';
import { bridge } from '@/utils/bridge';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

const T5_TYPES: Array<number> = [SITE_TYPE.T5_LOCAL, SITE_TYPE.T5_WEBDAV, SITE_TYPE.T5_SMB];

/** 豆瓣等图床带 Referer 反盗链，海报统一经主进程图片代理转发 */
const proxyPoster = (url?: string | null): string => {
  if (!url || !/^https?:\/\//.test(url)) return url || '';
  return `${PREFIX_API}/v1/file/image?url=${encodeURIComponent(url)}`;
};

interface SiteItem {
  id: string;
  name: string;
}

const { t } = useI18n();
const router = useRouter();
const tvStore = getTvStore();

const sites = ref<SiteItem[]>([]);
const activeSiteId = ref('');
const sourceName = computed(() => sites.value.find((s) => s.id === activeSiteId.value)?.name || t('nav.film'));
const dir = ref('');
const keyword = ref('');
const items = ref<(TvFilmItem & { score?: string; kind?: string; episodeCount?: number })[]>([]);
const page = ref(1);
const pagecount = ref(1);
const loading = ref(false);
const scanning = ref(false);
/** 强制重新刮削：忽略 nfo/DB 缓存，全部重新豆瓣刮削 */
const force = ref(false);
/** 列表媒体类型筛选：''=全部 / movie / tv（与站点/媒体源筛选叠加） */
const kindFilter = ref('' as '' | 'movie' | 'tv');

const toggleKind = (kind: 'movie' | 'tv'): void => {
  kindFilter.value = kindFilter.value === kind ? '' : kind;
  page.value = 1;
  load();
};
const showSource = ref(false);
const showKeyboard = ref(false);
const keyboardInitial = ref('');
/** 当前软键盘用途：dir=输入目录 / search=搜索 */
const keyboardMode = ref<'dir' | 'search' | 'rename'>('dir');
/** 目录浏览浮层状态 */
const showDirBrowser = ref(false);
const dirBrowserPath = ref('');
const dirBrowserList = ref<Array<{ name: string; path: string }>>([]);
interface IMediaSourceRow {
  id: string;
  name: string;
  path: string;
  isActive?: boolean;
  createdAt?: number;
}

/** 持久化媒体源列表（/v1/library/source） */
const mediaSources = ref<IMediaSourceRow[]>([]);
const showMSource = ref(false);
const activeMediaSource = ref<IMediaSourceRow | null>(null);
/** 删除当前源的两步确认 */
const delMSourceConfirm = ref(false);
let mDelTimer: number | undefined;
/** 目录浏览当前用途：新增媒体源（确认后写库）或仅作本次扫描目录 */
const addSourceMode = ref(false);

const resetMSourceDel = (): void => {
  delMSourceConfirm.value = false;
  if (mDelTimer !== undefined) {
    window.clearTimeout(mDelTimer);
    mDelTimer = undefined;
  }
};

const loadMSources = async (): Promise<void> => {
  try {
    const resp = await fetchLibrarySources();
    mediaSources.value = isArray(resp) ? resp : [];
  } catch {
    // 拉取失败保持现状
  }
};

const openMSource = async (): Promise<void> => {
  showMSource.value = true;
  resetMSourceDel();
  if (!mediaSources.value.length) await loadMSources();
  requestAnimationFrame(() => focusTo(mediaSources.value.length ? 'ms-0' : 'ms-add'));
};

const closeMSource = (): void => {
  showMSource.value = false;
  resetMSourceDel();
  requestAnimationFrame(() => focusTo('btn-msource'));
};

/** 选中媒体源：作为当前扫描目标并关闭浮层（扫描走 /v1/library/scan） */
const selectMSource = (src: IMediaSourceRow): void => {
  activeMediaSource.value = src;
  closeMSource();
  requestAnimationFrame(() => focusTo('btn-scan'));
};

/** 新增媒体源：打开目录浏览，确认后进入新增模式写入 mediaSources */
const addMSource = (): void => {
  addSourceMode.value = true;
  openDirBrowser();
};

/** 目录确认（新增模式）：写入持久化源并选中 */
const createMediaSource = async (path: string): Promise<void> => {
  const seg = path.replace(/[\\/]+$/, '').split(/[\\/]/);
  const name = seg.pop() || path;
  try {
    const doc = await addLibrarySource({ name, type: 'local', path });
    if (doc && typeof doc.id === 'string') {
      activeMediaSource.value = { id: doc.id, name: doc.name ?? name, path: doc.path ?? path };
    }
    await loadMSources();
  } catch {
    // 新增失败：保持现状（目录浏览已关闭）
  }
};

/** 删除当前媒体源：两步确认防误触 */
const delMSource = async (): Promise<void> => {
  if (!activeMediaSource.value) return;
  if (!delMSourceConfirm.value) {
    delMSourceConfirm.value = true;
    mDelTimer = window.setTimeout(resetMSourceDel, 3000);
    return;
  }
  resetMSourceDel();
  try {
    await delLibrarySources([activeMediaSource.value.id]);
  } catch {
    // 删除失败保持选中
  }
  activeMediaSource.value = null;
  await loadMSources();
  requestAnimationFrame(() => focusTo('btn-msource'));
};

/** 单条删除两步确认：记录待确认删除的条目 id（Kodi 式） */
const confirmDelId = ref('');
/** 纠错目标条目 id（rename 键盘确认后单条改名重刮） */
const fixTargetId = ref('');
let delConfirmTimer: number | undefined;

const resetDelConfirm = (): void => {
  confirmDelId.value = '';
  if (delConfirmTimer !== undefined) {
    window.clearTimeout(delConfirmTimer);
    delConfirmTimer = undefined;
  }
};

/** 单条删除：两步确认防误触，确认后从媒体库移除 */
const handleDelItem = async (item: TvFilmItem & { score?: string }): Promise<void> => {
  if (confirmDelId.value !== item.id) {
    confirmDelId.value = item.id;
    delConfirmTimer = window.setTimeout(resetDelConfirm, 3000);
    requestAnimationFrame(() => focusTo(`item-del-${items.value.findIndex((i) => i.id === item.id)}`));
    return;
  }
  resetDelConfirm();
  try {
    await delMedia({ id: [item.id] });
    items.value = items.value.filter((i) => i.id !== item.id);
  } catch {
    // 删除失败保持现状
  }
  requestAnimationFrame(() => focusTo('btn-scan'));
};

onMounted(async () => {
  await loadSites();
  await load();
});

onBeforeUnmount(() => {
  resetDelConfirm();
  resetMSourceDel();
});

/** 站点列表：仅展示 T5 类型源 */
const loadSites = async (): Promise<void> => {
  try {
    const resp = await fetchSiteActive();
    if (isArray(resp?.list) && !isArrayEmpty(resp.list)) {
      sites.value = resp.list
        .filter((site: IModels['site']) => T5_TYPES.includes(site.type))
        .map((site: IModels['site']) => ({ id: site.id, name: site.name }));
    } else {
      sites.value = [];
    }
    if (!activeSiteId.value && sites.value.length) {
      activeSiteId.value = sites.value[0].id;
    }
  } catch {
    sites.value = [];
  }
};

const load = async (): Promise<void> => {
  loading.value = true;
  try {
    const PAGE_SIZE = 30;
    const resp = await fetchMediaPage({
      pageNum: page.value,
      pageSize: PAGE_SIZE,
      kw: keyword.value.trim() || undefined,
      // 已选媒体源 → 只看该源入库条目（siteId=源 id）；未选 → 全库
      siteId: activeMediaSource.value?.id || undefined,
      kind: kindFilter.value || undefined,
    });
    const list = resp?.list ?? [];
    items.value = list.map((item: any) => ({
      id: item.id ?? '',
      name: item.name ?? '',
      cover: item.poster ?? '',
      remarks: item.year ? String(item.year) : '',
      score: item.score ?? '',
      kind: item.kind ?? '',
      episodeCount: item.episodeCount ?? 0,
    }));
    const total = Number(resp?.total) || 0;
    pagecount.value = Math.max(1, Math.ceil(total / PAGE_SIZE));
  } catch {
    items.value = [];
    pagecount.value = 1;
  } finally {
    loading.value = false;
    requestAnimationFrame(() => {
      if (items.value.length) focusTo('item-0');
      else focusTo('btn-scan');
    });
  }
};

const changePage = (next: number): void => {
  if (next < 1 || (pagecount.value && next > pagecount.value)) return;
  page.value = next;
  load();
};

const changeSource = async (site: SiteItem): Promise<void> => {
  showSource.value = false;
  activeSiteId.value = site.id;
  if (!tvStore.uuid) {
    await tvStore.setActive(site.id, site.name);
  }
  requestAnimationFrame(() => focusTo('btn-scan'));
};

/** 打开纠错键盘：输入正确片名 → 确认后单条改名重刮（POST /v1/library/rescrape） */
const openFixItem = (item: TvFilmItem): void => {
  fixTargetId.value = item.id;
  keyboardMode.value = 'rename';
  keyboardInitial.value = item.name || '';
  showKeyboard.value = true;
};

const openSearch = (): void => {
  keyboardMode.value = 'search';
  keyboardInitial.value = keyword.value;
  showKeyboard.value = true;
};

/** 打开目录浏览浮层：从当前目录（或家目录）开始列出子目录 */
const openDirBrowser = async (): Promise<void> => {
  showDirBrowser.value = true;
  const start = dir.value || (await bridge.getPathSystem('home')) || '/';
  dirBrowserPath.value = start;
  await loadDirBrowser();
  requestAnimationFrame(() => focusTo(dirBrowserList.value.length ? 'dir-0' : 'dir-up'));
};

const loadDirBrowser = async (): Promise<void> => {
  try {
    // 只列目录（directoriesOnly 走 IPC 选项，exclude 回调无法跨 IPC 序列化），depth=0 仅当前层；
    // readDir 返回完整路径，取 basename 作为显示名，保留完整路径供进入
    const entries = await bridge.readDir(dirBrowserPath.value || '/', 0, { directoriesOnly: true });
    dirBrowserList.value = entries
      .map((p) => p.replace(/[\\/]+$/, ''))
      .filter((p) => p !== dirBrowserPath.value && p !== (dirBrowserPath.value || '/'))
      .map((p) => ({ name: p.split(/[\\/]/).pop() || p, path: p }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    dirBrowserList.value = [];
  }
};

/** 进入子目录：直接用完整路径，避免二次拼接出错 */
const dirBrowserEnter = async (item: { name: string; path: string }): Promise<void> => {
  dirBrowserPath.value = item.path;
  await loadDirBrowser();
  requestAnimationFrame(() => focusTo(dirBrowserList.value.length ? 'dir-0' : 'dir-up'));
};

/** 返回上级目录 */
const dirBrowserUp = async (): Promise<void> => {
  const parts = dirBrowserPath.value.split('/').filter(Boolean);
  parts.pop();
  dirBrowserPath.value = parts.length ? `/${parts.join('/')}` : '';
  await loadDirBrowser();
  requestAnimationFrame(() => focusTo(dirBrowserList.value.length ? 'dir-0' : 'dir-up'));
};

/** 选中当前浏览目录：新增媒体源模式 → 写入持久化源；否则作为本次扫描目录 */
const dirBrowserConfirm = async (): Promise<void> => {
  const picked = dirBrowserPath.value;
  closeDirBrowser();
  if (addSourceMode.value) {
    addSourceMode.value = false;
    if (picked) await createMediaSource(picked);
    requestAnimationFrame(() => focusTo('btn-msource'));
    return;
  }
  dir.value = picked;
  requestAnimationFrame(() => focusTo('btn-scan'));
};

const closeDirBrowser = (): void => {
  showDirBrowser.value = false;
  requestAnimationFrame(() => focusTo('btn-dir'));
};

// 目录浏览浮层：列表为异步加载，不传 openedId，由 openDirBrowser 在数据就绪后聚焦；back 统一关闭
useTvOverlay({
  visible: showDirBrowser,
  closedId: 'btn-dir',
  onClose: () => {
    showDirBrowser.value = false;
  },
});

const onKeyboardInput = (value: string): void => {
  if (keyboardMode.value === 'dir') dir.value = value;
  else if (keyboardMode.value === 'search') keyword.value = value;
  // rename：输入内容仅在确认时用于重刮检索
};

const onKeyboardConfirm = async (value: string): Promise<void> => {
  showKeyboard.value = false;
  if (keyboardMode.value === 'dir') {
    dir.value = value;
    requestAnimationFrame(() => focusTo('btn-scan'));
    return;
  }
  if (keyboardMode.value === 'rename') {
    const targetId = fixTargetId.value;
    fixTargetId.value = '';
    if (targetId) {
      try {
        const resp: any = await rescrapeLibraryMedia(targetId, value);
        if (resp?.isScraped) MessagePlugin.success(`${t('common.success')}：${resp?.name ?? ''}`);
        else MessagePlugin.warning(t('pages.library.fixFail'));
      } catch (error) {
        MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
      }
      await load();
    }
    requestAnimationFrame(() => focusTo(items.value.length ? 'item-0' : 'btn-source'));
    return;
  }
  keyword.value = value.trim();
  page.value = 1;
  load();
};

const handleScan = async (): Promise<void> => {
  // 已选持久化媒体源 → 走 /v1/library/scan（源 id 作 siteId，成功后服务端回写 lastScannedAt）
  if (activeMediaSource.value?.id) {
    scanning.value = true;
    try {
      await scanLibrarySource(activeMediaSource.value.id, force.value);
      page.value = 1;
      keyword.value = '';
      await load();
    } finally {
      scanning.value = false;
    }
    return;
  }
  if (!dir.value) return;

  scanning.value = true;
  try {
    await scanMedia({ siteId: activeSiteId.value || undefined, dir: dir.value, force: force.value });
    page.value = 1;
    keyword.value = '';
    await load();
  } finally {
    scanning.value = false;
  }
};

const goDetail = (item: TvFilmItem): void => {
  router.push(`/tv/film/detail?id=${item.id}&uuid=${activeSiteId.value}&from=library`);
};

// 源选择浮层：打开进浮层焦点，关闭回到扫描按钮，back 统一关闭
useTvOverlay({
  visible: showSource,
  openedId: 'src-0',
  closedId: 'btn-scan',
  onClose: () => {
    showSource.value = false;
  },
});

// 媒体源浮层：焦点/back 同上；关闭时清理删除两步确认
useTvOverlay({
  visible: showMSource,
  openedId: 'ms-0',
  closedId: 'btn-msource',
  onClose: () => {
    showMSource.value = false;
    resetMSourceDel();
  },
});
</script>
