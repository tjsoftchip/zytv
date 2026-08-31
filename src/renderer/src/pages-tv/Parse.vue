<template>
  <div class="tv-parse">
    <div v-if="osdMsg" class="tv-osd">{{ osdMsg }}</div>

    <div class="tv-toolbar">
      <div v-focusable="{ id: 'btn-site' }" class="tv-chip tv-chip--source" @click="showSite = true">
        <t-icon name="app" />
        <span>{{ t('pages.parse.platform.title') }}：{{ siteName }}</span>
      </div>

      <div v-focusable="{ id: 'btn-line' }" class="tv-chip tv-chip--source" @click="showLine = true">
        <t-icon name="link" />
        <span>{{ t('pages.parse.title') }}：{{ lineName }}</span>
      </div>

      <div v-focusable="{ id: 'btn-url' }" class="tv-chip tv-chip--source" @click="showKeyboard = true">
        <t-icon name="edit-1" />
        <span v-if="url">{{ url }}</span>
        <span v-else>{{ t('pages.parse.input.placeholder') }}</span>
      </div>

      <div v-focusable="{ id: 'btn-parse' }" class="tv-chip is-active" @click="openInWebview">
        <t-icon name="browse" />
        <span>{{ t('pages.parse.openInWebview') }}</span>
      </div>
    </div>

    <div v-if="loading" class="tv-empty">{{ t('common.loading') }}</div>
    <div v-else-if="resultUrl" class="tv-detail__actions">
      <div v-focusable="{ id: 'btn-play-result' }" class="tv-btn-play" @click="play(resultUrl)">
        <t-icon name="play" />
        <span>{{ t('pages.parse.playDirect') }}</span>
      </div>
    </div>
    <div v-else-if="searched" class="tv-empty">{{ t('common.empty') }}</div>

    <!-- 内置网站浏览（webview，与普通模式解析页一致：打开网站 → 找到视频页 → 解析当前页） -->
    <div class="tv-parse__webview">
      <div class="tv-toolbar tv-parse__webview-bar">
        <div v-focusable="{ id: 'btn-wb-back' }" class="tv-chip" @click="webviewGo('back')">
          <t-icon name="chevron-left" />
          <span>{{ t('common.prev') }}</span>
        </div>
        <div v-focusable="{ id: 'btn-wb-fwd' }" class="tv-chip" @click="webviewGo('forward')">
          <span>{{ t('common.next') }}</span>
          <t-icon name="chevron-right" />
        </div>
        <div v-focusable="{ id: 'btn-wb-refresh' }" class="tv-chip" @click="webviewGo('refresh')">
          <t-icon name="refresh" />
          <span>{{ t('common.refresh') }}</span>
        </div>
        <div v-focusable="{ id: 'btn-wb-parse' }" class="tv-chip is-active" @click="parseCurrentPage">
          <t-icon name="play-circle" />
          <span>{{ t('pages.parse.play') }}</span>
        </div>
      </div>
      <div class="tv-parse__webview-body">
        <webview-view ref="webviewRef" appid="analyze" :src="activeSiteUrl" />
      </div>
    </div>

    <!-- 内置视频网站选择浮层（普通模式平台） -->
    <div v-if="showSite" class="tv-overlay">
      <div class="tv-overlay__panel">
        <div class="tv-subtitle">{{ t('common.select') }} · {{ t('pages.parse.platform.title') }}</div>
        <div class="tv-source-panel">
          <div
            v-for="(site, idx) in sites"
            :key="site.id"
            v-focusable="{ id: `site-${idx}` }"
            class="tv-source-item"
            :class="[{ 'is-active': site.id === activeSite }]"
            @click="selectSite(site)"
          >
            {{ t(`pages.parse.platform.${site.id}`) }}
          </div>
        </div>
      </div>
    </div>

    <div v-if="showLine" class="tv-overlay">
      <div class="tv-overlay__panel">
        <div class="tv-subtitle">{{ t('common.select') }} · {{ t('pages.parse.title') }}</div>
        <div class="tv-source-panel">
          <div
            v-for="(line, idx) in lines"
            :key="line.id"
            v-focusable="{ id: `line-${idx}` }"
            class="tv-source-item"
            :class="[{ 'is-active': line.id === activeLine }]"
            @click="selectLine(line)"
          >
            {{ line.name }}
          </div>
        </div>
      </div>
    </div>

    <tv-soft-keyboard
      v-model:visible="showKeyboard"
      mode="text"
      :initial="url"
      :suggest="false"
      @input="url = $event"
      @confirm="onUrlConfirm"
    />
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchAnalyzeActive, fetchAnalyzePage, fetchParse } from '@/api/parse';
import WebviewView from '@/components/webview/index.vue';
import { china as CN_PLATFORM, other as OTHER_PLATFORM } from '@/config/parse';
import { useSettingStore } from '@/store';
import { focusTo } from '@/tv/keymap';
import { buildPlayQuery } from '@/tv/play';
import { useTvOverlay } from '@/tv/useTvOverlay';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

const router = useRouter();
const { t } = useI18n();
const settingStore = useSettingStore();

const webviewRef = useTemplateRef<typeof WebviewView | null>('webviewRef');

const sites = computed(() => (settingStore.isCHS ? CN_PLATFORM : OTHER_PLATFORM).filter((s) => s.show));
const activeSite = ref('');
const showSite = ref(false);
/** 当前 webview 加载的网站地址（默认第一个内置网站） */
const activeSiteUrl = ref('');

const lines = ref<Array<{ id: string; name: string }>>([]);
const activeLine = ref('');
const url = ref('');
const loading = ref(false);
const searched = ref(false);
const resultUrl = ref('');
const showLine = ref(false);
const showKeyboard = ref(false);

const siteName = computed(() => (activeSite.value ? t(`pages.parse.platform.${activeSite.value}`) : t('common.auto')));
const lineName = computed(() => lines.value.find((l) => l.id === activeLine.value)?.name || t('common.auto'));

const onUrlConfirm = (value: string): void => {
  showKeyboard.value = false;
  url.value = value.trim();
};

const selectLine = (line: { id: string; name: string }): void => {
  showLine.value = false;
  activeLine.value = line.id;
};

/** 选中内置视频网站：把网站首页加载进 webview 浏览，并把默认网址自动填入解析地址（与桌面模式一致） */
const selectSite = (site: { id: string; url: string; search?: string }): void => {
  showSite.value = false;
  activeSite.value = site.id;
  loadWebview(site.url);
  url.value = site.url;
};

/** webview 导航控制：后退/前进/刷新 */
const webviewGo = (action: 'back' | 'forward' | 'refresh'): void => {
  const wv = webviewRef.value as any;
  if (!wv) return;
  if (action === 'back') wv.goBack?.();
  else if (action === 'forward') wv.goForward?.();
  else wv.reload?.();
};

/**
 * 把地址加载进 webview（补全协议后同时更新地址状态与内核导航）。
 * WebviewView 只在挂载时读取一次 src prop，后续导航必须显式调用其 loadUrl。
 */
const loadWebview = (target: string): void => {
  if (!target || target === 'about:blank') return;
  let next = target.trim();
  // 自动补全协议
  if (!/^https?:\/\//i.test(next)) next = `https://${next}`;
  activeSiteUrl.value = next;
  const wv = webviewRef.value as any;
  if (wv?.loadUrl) wv.loadUrl(next);
  else wv?.loadURL?.(next);
};

/** 确定键：把地址栏中的网站在 webview 中打开（与桌面模式一致） */
const openInWebview = (): void => {
  if (!url.value || url.value === 'about:blank') {
    showOsd(t('pages.parse.message.invalidAddress'));
    return;
  }
  loadWebview(url.value);
};

/** 解析当前 webview 页面：读取当前 URL 调解析接口（与普通模式一致） */
const parseCurrentPage = async (): Promise<void> => {
  const wv = webviewRef.value as any;
  const current = wv?.getURL?.() || activeSiteUrl.value || '';
  if (!current || current === 'about:blank') {
    showOsd(t('pages.parse.message.invalidAddress'));
    return;
  }
  url.value = current;
  await parse();
};

/** OSD 提示（无全局提示组件时复用简单文本） */
const osdMsg = ref('');
let osdTimer: number | undefined;
const showOsd = (msg: string): void => {
  osdMsg.value = msg;
  if (osdTimer) window.clearTimeout(osdTimer);
  osdTimer = window.setTimeout(() => {
    osdMsg.value = '';
  }, 2000);
};

const loadLines = async (): Promise<void> => {
  try {
    const resp = await fetchAnalyzePage({ pageNum: 1, pageSize: 100 });
    lines.value = (resp?.list ?? []).map((item: any) => ({ id: item.id ?? '', name: item.name ?? '' }));
    const activeResp = await fetchAnalyzeActive();
    activeLine.value = activeResp?.default?.id ?? lines.value[0]?.id ?? '';
  } catch {
    lines.value = [];
  }
};

const parse = async (): Promise<void> => {
  if (!url.value || !activeLine.value) return;
  loading.value = true;
  searched.value = false;
  resultUrl.value = '';
  try {
    const resp = await fetchParse({ id: activeLine.value, url: url.value });
    resultUrl.value = resp?.data?.url ?? resp?.url ?? '';
    searched.value = true;
  } catch {
    searched.value = true;
  } finally {
    loading.value = false;
    requestAnimationFrame(() => {
      if (resultUrl.value) focusTo('btn-play-result');
      else focusTo('btn-url');
    });
  }
};

const play = (target: string): void => {
  const session = {
    uuid: '',
    flag: '',
    flagList: [],
    episodesByFlag: { '': [{ text: t('common.featureFilm'), link: target }] },
    index: 0,
    name: url.value,
    type: 'parse' as const,
    reverse: false,
  };
  router.push(`/tv/player?data=${buildPlayQuery(session)}`);
};

onMounted(async () => {
  activeSite.value = sites.value[0]?.id ?? '';
  url.value = sites.value[0]?.url ?? '';
  // 默认平台网址自动填入解析地址并直接加载进 webview（与桌面模式一致）
  loadWebview(url.value);
  await loadLines();
  requestAnimationFrame(() => {
    focusTo('btn-url');
  });
});

// 线路/平台浮层：打开进浮层焦点，关闭回到触发按钮，back 统一关闭全部浮层
useTvOverlay({
  visible: showLine,
  openedId: 'line-0',
  closedId: 'btn-line',
  onClose: () => {
    showLine.value = false;
  },
});

useTvOverlay({
  visible: showSite,
  openedId: 'site-0',
  closedId: 'btn-site',
  onClose: () => {
    showSite.value = false;
  },
});

watch(
  () => showKeyboard.value,
  (visible) => {
    if (!visible) requestAnimationFrame(() => focusTo('btn-url'));
  },
);
</script>
<style lang="less" scoped>
/* 内置网站浏览区（webview） */
.tv-parse__webview {
  display: flex;
  flex-direction: column;
  gap: var(--tv-spacing-sm);
  height: calc(100vh - 220px);
  margin-top: var(--tv-spacing-md);
}

.tv-parse__webview-bar {
  flex-shrink: 0;
}

.tv-parse__webview-body {
  flex: 1;
  min-height: 0;
  border-radius: var(--tv-radius-md);
  overflow: hidden;
  background: #fff;
}

.tv-parse__webview-body :deep(.webview-container),
.tv-parse__webview-body :deep(.webview),
.tv-parse__webview-body :deep(webview) {
  width: 100%;
  height: 100%;
}
</style>
