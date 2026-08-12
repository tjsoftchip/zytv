<template>
  <div class="tv-parse">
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

      <div v-focusable="{ id: 'btn-parse' }" class="tv-chip is-active" @click="parse">
        <t-icon name="play-circle" />
        <span>{{ t('common.confirm') }}</span>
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
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchAnalyzeActive, fetchAnalyzePage, fetchParse } from '@/api/parse';
import { china as CN_PLATFORM, other as OTHER_PLATFORM } from '@/config/parse';
import { useSettingStore } from '@/store';
import { focusTo } from '@/tv/keymap';
import { buildPlayQuery } from '@/tv/play';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

const router = useRouter();
const { t } = useI18n();
const settingStore = useSettingStore();

const sites = computed(() => (settingStore.isCHS ? CN_PLATFORM : OTHER_PLATFORM).filter((s) => s.show));
const activeSite = ref('');
const showSite = ref(false);

const lines = ref<Array<{ id: string; name: string }>>([]);
const activeLine = ref('');
const url = ref('');
const loading = ref(false);
const searched = ref(false);
const resultUrl = ref('');
const showLine = ref(false);
const showKeyboard = ref(false);

const siteName = computed(
  () => t(`pages.parse.platform.${activeSite.value}`) || sites.value[0]?.id || t('common.auto'),
);
const lineName = computed(() => lines.value.find((l) => l.id === activeLine.value)?.name || t('common.auto'));

const onUrlConfirm = (value: string): void => {
  showKeyboard.value = false;
  url.value = value.trim();
};

const selectLine = (line: { id: string; name: string }): void => {
  showLine.value = false;
  activeLine.value = line.id;
};

/** 选中内置视频网站：把网站首页地址填入输入框，便于复制具体视频页 URL 后解析 */
const selectSite = (site: { id: string; url: string; search?: string }): void => {
  showSite.value = false;
  activeSite.value = site.id;
  // 优先填入搜索地址模板（把 {kw} 占位替换为待输入提示），否则填入网站首页
  url.value = (site.search ?? site.url).replace('{kw}', '');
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
    episodesByFlag: { '': [{ text: '正片', link: target }] },
    index: 0,
    name: url.value,
    type: 'parse' as const,
    reverse: false,
  };
  router.push(`/tv/player?data=${buildPlayQuery(session)}`);
};

onMounted(async () => {
  activeSite.value = sites.value[0]?.id ?? '';
  await loadLines();
  requestAnimationFrame(() => {
    focusTo('btn-url');
  });
  window.addEventListener('tv:overlay-back', onOverlayBack);
});

onBeforeUnmount(() => {
  window.removeEventListener('tv:overlay-back', onOverlayBack);
});

watch(
  () => showLine.value,
  (visible) => {
    requestAnimationFrame(() => {
      if (visible) focusTo('line-0');
      else focusTo('btn-line');
    });
  },
);

watch(
  () => showSite.value,
  (visible) => {
    requestAnimationFrame(() => {
      if (visible) focusTo('site-0');
      else focusTo('btn-site');
    });
  },
);

const onOverlayBack = (): void => {
  showLine.value = false;
  showSite.value = false;
};

watch(
  () => showKeyboard.value,
  (visible) => {
    if (!visible) requestAnimationFrame(() => focusTo('btn-url'));
  },
);
</script>
