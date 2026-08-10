<template>
  <div class="tv-home">
    <!-- 顶部工具栏：源切换 + 搜索框 + 功能菜单 -->
    <div class="tv-toolbar">
      <div v-focusable="{ id: 'source-switch' }" class="tv-card tv-card--toolbar" @click="toggleSourceList">
        <t-icon name="swap" class="tv-card__icon" />
        <span class="tv-card__label">{{ activeSourceName }}</span>
      </div>

      <input
        v-model="searchValue"
        v-focusable="{ id: 'search-input' }"
        class="tv-input"
        type="text"
        :placeholder="t('pages.film.searchPlaceholder')"
        @keydown.enter="doSearch"
      />

      <div v-focusable="{ id: 'menu-live' }" class="tv-card tv-card--toolbar" @click="goTo('/tv/live')">
        <t-icon name="play-circle" class="tv-card__icon" />
        <span class="tv-card__label">{{ t('nav.live') }}</span>
      </div>
      <div v-focusable="{ id: 'menu-parse' }" class="tv-card tv-card--toolbar" @click="goTo('/tv/parse')">
        <t-icon name="link" class="tv-card__icon" />
        <span class="tv-card__label">{{ t('nav.parse') }}</span>
      </div>
      <div v-focusable="{ id: 'menu-setting' }" class="tv-card tv-card--toolbar" @click="goTo('/tv/setting')">
        <t-icon name="setting" class="tv-card__icon" />
        <span class="tv-card__label">{{ t('nav.setting') }}</span>
      </div>
    </div>

    <!-- 源切换浮层（纵向列表，方向键 down/up 即可在源之间移动） -->
    <div v-if="showSourceList" class="tv-source-list">
      <div
        v-for="(site, idx) in sources"
        :key="site.id"
        v-focusable="{ id: `source-${idx}` }"
        class="tv-card tv-card--source"
        @click="changeSource(site)"
      >
        <span class="tv-card__label">{{ site.name }}</span>
      </div>
    </div>

    <!-- 瀑布式媒体墙 -->
    <div class="tv-wall">
      <div
        v-for="(item, idx) in items"
        :key="item.id"
        v-focusable="{ id: `item-${idx}` }"
        class="tv-card tv-card--poster"
        @click="goDetail(item.id)"
      >
        <div class="tv-card__poster">
          <img v-if="item.cover" :src="item.cover" :alt="item.name" loading="lazy" />
          <t-icon v-else name="image" class="tv-card__placeholder" />
        </div>
        <span class="tv-card__label">{{ item.name }}</span>
        <span v-if="item.remarks" class="tv-card__remarks">{{ item.remarks }}</span>
      </div>
    </div>

    <p v-if="!items.length && !loading" class="tv-empty">{{ t('common.empty') }}</p>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchCmsHomeVod, fetchCmsSearch, fetchSiteActive } from '@/api/film';
import { focusTo } from '@/tv/keymap';

const { t } = useI18n();
const router = useRouter();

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

const sources = ref<SiteItem[]>([]);
const activeSource = ref<SiteItem>({ id: '', name: '' });
const showSourceList = ref(false);
const items = ref<FilmItem[]>([]);
const searchValue = ref('');
const loading = ref(false);

const activeSourceName = computed(() => activeSource.value.name || t('nav.film'));

const goTo = (path: string): void => {
  router.push(path);
};

const goDetail = (id: string): void => {
  // cms/detail 需要 uuid（站点）+ ids（影片）两个参数，跳转时带上当前站点 uuid
  router.push(`/tv/film/detail?id=${id}&uuid=${activeSource.value.id}`);
};

const toggleSourceList = (): void => {
  showSourceList.value = !showSourceList.value;
  // 展开后把焦点移入列表首项，收起后回到源切换按钮（否则焦点停留按钮无法移动）
  if (showSourceList.value && sources.value.length) {
    requestAnimationFrame(() => focusTo('source-0'));
  } else {
    requestAnimationFrame(() => focusTo('source-switch'));
  }
};

const loadSources = async (): Promise<void> => {
  try {
    const resp = await fetchSiteActive();
    const list = resp?.list ?? [];
    sources.value = list.map((item: any) => ({ id: item.id ?? '', name: item.name ?? '' }));
    // resp.default 可能为空对象 {}（非 null），?? 不会回退；用 ?.id 判断后回退到列表首个
    const defaultSite = resp?.default?.id ? resp.default : (list?.[0] ?? null);
    if (defaultSite?.id) {
      activeSource.value = { id: defaultSite.id, name: defaultSite.name ?? '' };
    }
  } catch {
    sources.value = [];
  }
};

const changeSource = async (site: SiteItem): Promise<void> => {
  activeSource.value = site;
  showSourceList.value = false;
  searchValue.value = '';
  await loadHome();
};

const doSearch = async (): Promise<void> => {
  showSourceList.value = false;
  await loadHome();
};

const loadHome = async (): Promise<void> => {
  const wd = searchValue.value.trim();
  const uuid = activeSource.value.id;
  if (!uuid) return;

  loading.value = true;
  try {
    let resp;
    if (wd) {
      resp = await fetchCmsSearch({ uuid, wd });
    } else {
      // 瀑布流浏览用 homeVod（cms/home 只返回 class 分类，没有 list 视频列表）
      resp = await fetchCmsHomeVod({ uuid });
    }
    const list = resp?.list ?? [];
    items.value = list.map((item: any) => ({
      id: String(item.vod_id ?? ''),
      name: item.vod_name ?? '',
      cover: item.vod_pic ?? '',
      remarks: item.vod_remarks ?? '',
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
  await loadSources();
  await loadHome();
});
</script>
<style lang="less" scoped>
.tv-home {
  padding: var(--tv-spacing-xl);
}

.tv-toolbar {
  display: flex;
  gap: var(--tv-spacing-md);
  align-items: center;
  margin-bottom: var(--tv-spacing-lg);
  flex-wrap: wrap;
}

.tv-card--toolbar {
  flex-direction: row;
  min-height: 72px;
  padding: var(--tv-spacing-sm) var(--tv-spacing-md);
  gap: var(--tv-spacing-sm);
}

.tv-card--toolbar .tv-card__icon {
  font-size: 28px;
  margin-bottom: 0;
}

.tv-input {
  flex: 1;
  min-width: 240px;
  min-height: 72px;
  padding: 0 var(--tv-spacing-md);
  font-size: var(--tv-font-body);
  color: var(--tv-text-primary);
  background: var(--td-bg-color-container, #1f1f1f);
  border: none;
  border-radius: 12px;
  outline: none;
  caret-color: var(--tv-focus-border-color, #0052d9);
}

.tv-input::placeholder {
  color: var(--tv-text-secondary);
  opacity: 0.5;
}

.tv-source-list {
  display: flex;
  flex-direction: column;
  gap: var(--tv-spacing-sm);
  margin-bottom: var(--tv-spacing-lg);
  padding: var(--tv-spacing-md);
  background: var(--td-bg-color-container, #1f1f1f);
  border-radius: 12px;
  max-height: 60vh;
  overflow-y: auto;
}

.tv-card--source {
  flex-direction: row;
  min-height: 64px;
  justify-content: flex-start;
  padding: var(--tv-spacing-sm) var(--tv-spacing-md);
}

.tv-wall {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: var(--tv-spacing-lg);
}

.tv-card--poster {
  min-height: 260px;
}

.tv-card--poster .tv-card__poster {
  width: 100%;
  height: 200px;
  margin-bottom: var(--tv-spacing-sm);
  background: var(--td-bg-color-secondarycontainer, #2a2a2a);
  border-radius: 8px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.tv-card--poster .tv-card__poster img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.tv-card--poster .tv-card__placeholder {
  font-size: 64px;
  color: var(--tv-text-secondary);
}

.tv-card__remarks {
  margin-top: var(--tv-spacing-xs);
  color: var(--tv-text-secondary);
  font-size: 20px;
}

.tv-empty {
  margin-top: var(--tv-spacing-lg);
  color: var(--tv-text-secondary);
  font-size: var(--tv-font-body);
  text-align: center;
}
</style>
