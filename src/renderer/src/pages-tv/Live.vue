<template>
  <div class="tv-live">
    <div class="tv-toolbar">
      <div v-focusable="{ id: 'btn-source' }" class="tv-chip tv-chip--source" @click="showSource = true">
        <t-icon name="swap" />
        <span>{{ sourceName }}</span>
        <t-icon name="chevron-down" />
      </div>

      <!-- 分类默认折叠：工具栏只保留一个分类按钮，点击弹出分类浮层（默认全部） -->
      <div v-focusable="{ id: 'btn-group' }" class="tv-chip tv-chip--source" @click="showGroup = true">
        <t-icon name="category" />
        <span>{{ activeGroup === '' ? t('common.all') : activeGroup }}</span>
        <t-icon name="chevron-down" />
      </div>
    </div>

    <div v-if="loading" class="tv-empty">{{ t('common.loading') }}</div>
    <div v-else-if="!channels.length" class="tv-empty">{{ t('common.empty') }}</div>

    <div v-else class="tv-poster-grid">
      <div
        v-for="(ch, idx) in channels"
        :key="ch.id"
        v-focusable="{ id: `ch-${idx}` }"
        class="tv-poster"
        @click="play(ch)"
      >
        <div class="tv-poster__thumb">
          <img v-if="ch.logo" :src="ch.logo" :alt="ch.name" loading="lazy" style="object-fit: contain; padding: 12px" />
          <t-icon v-else name="tv" style="font-size: 56px; color: var(--tv-text-secondary)" />
        </div>
        <div class="tv-poster__name">{{ ch.name }}</div>
      </div>
    </div>

    <!-- 直播源切换浮层（与首页源选择同一套交互） -->
    <div v-if="showSource" class="tv-overlay">
      <div class="tv-overlay__panel">
        <div class="tv-subtitle">{{ t('common.select') }} · {{ sourceName }}</div>
        <div class="tv-source-panel">
          <div
            v-for="(site, idx) in sources"
            :key="site.id"
            v-focusable="{ id: `src-${idx}` }"
            class="tv-source-item"
            :class="[{ 'is-active': site.id === activeIptv }]"
            @click="changeSource(site)"
          >
            {{ site.name }}
          </div>
        </div>
      </div>
    </div>

    <!-- 分类浮层：默认折叠，点击分类按钮展开 -->
    <div v-if="showGroup" class="tv-overlay">
      <div class="tv-overlay__panel">
        <div class="tv-subtitle">{{ t('common.select') }} · {{ t('common.group') }}</div>
        <div class="tv-source-panel">
          <div
            v-for="(g, idx) in groupOptions"
            :key="g"
            v-focusable="{ id: `grp-${idx}` }"
            class="tv-source-item"
            :class="[{ 'is-active': g === activeGroup }]"
            @click="selectGroup(g)"
          >
            {{ g === '' ? t('common.all') : g }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchChannelPage, fetchIptvActive, putIptvDefault } from '@/api/live';
import { focusTo } from '@/tv/keymap';
import { buildPlayQuery } from '@/tv/play';
import { useTvOverlay } from '@/tv/useTvOverlay';

interface IptvSource {
  id: string;
  name: string;
}

interface TvChannel {
  id: string;
  name: string;
  api: string;
  logo?: string;
  group?: string;
  /** 回看模板（服务端 M3U 解析产出，PLTV/TVOD 或 catchup-source） */
  playback?: string;
  /** 聚合后的全部播放线路 */
  urls: string[];
}

const router = useRouter();
const { t } = useI18n();

const sources = ref<IptvSource[]>([]);
const activeIptv = ref('');
const groups = ref<string[]>([]);
const activeGroup = ref('');
const channels = ref<TvChannel[]>([]);
const allChannels = ref<TvChannel[]>([]);
const loading = ref(true);
const showSource = ref(false);
const showGroup = ref(false);

/** 分类浮层选项：始终包含"全部"，其余按频道分组去重 */
const groupOptions = computed<string[]>(() => {
  const set = new Set<string>(groups.value);
  set.add('');
  return Array.from(set);
});

/** 当前直播源名（computed 随语言/源切换实时更新） */
const sourceName = computed(() => sources.value.find((s) => s.id === activeIptv.value)?.name || t('nav.live'));

const play = (ch: TvChannel): void => {
  // 直播频道聚合：同名的多条线路合并为一个 episode 列表
  // uuid 留空 → Player.vue 的 resolvePlayUrl 直接用 link 作为播放地址
  const links = ch.urls.length ? ch.urls : [ch.api];
  const episodes = links.map((url, i) => ({ text: `${ch.name}-${i + 1}`, link: url }));
  // 同源频道列表：播放界面上下键/确定键 tvbox 式切换频道
  const channelList = channels.value.length ? channels.value : allChannels.value;
  const session = {
    uuid: '',
    flag: '',
    flagList: [],
    episodesByFlag: { '': episodes },
    index: 0,
    name: ch.name,
    type: 'live' as const,
    reverse: false,
    channels: channelList.map((c) => ({
      name: c.name,
      urls: c.urls.length ? c.urls : [c.api],
      playback: c.playback || '',
    })),
    channelIndex: channelList.findIndex((c) => c.id === ch.id),
  };
  router.push(`/tv/player?data=${buildPlayQuery(session)}`);
};

const selectGroup = (g: string): void => {
  showGroup.value = false;
  activeGroup.value = g;
  channels.value = g === '' ? allChannels.value : allChannels.value.filter((ch) => ch.group === g);
  requestAnimationFrame(() => {
    if (channels.value.length) focusTo('ch-0');
    else focusTo('btn-group');
  });
};

const loadSources = async (): Promise<void> => {
  try {
    const resp = await fetchIptvActive();
    sources.value = (resp?.list ?? []).map((item: any) => ({ id: item.id ?? '', name: item.name ?? '' }));
    activeIptv.value = resp?.default ?? sources.value[0]?.id ?? '';
  } catch {
    sources.value = [];
  }
};

const loadChannels = async (): Promise<void> => {
  try {
    const resp = await fetchChannelPage({ pageNum: 1, pageSize: 500 });
    const list = resp?.list ?? [];

    // 按频道名聚合：同名频道的多条 api 合并到 urls 数组
    const map = new Map<string, TvChannel>();
    for (const item of list) {
      const name = String(item.name ?? '').trim();
      if (!name) continue;
      const api = String(item.api ?? item.url ?? '').trim();
      if (!api) continue;
      const existing = map.get(name);
      if (existing) {
        existing.urls.push(api);
        existing.playback ||= item.playback || '';
      } else {
        map.set(name, {
          id: String(item.id ?? ''),
          name,
          api,
          logo: item.logo ?? '',
          group: item.group ?? '',
          playback: item.playback || '',
          urls: [api],
        });
      }
    }
    const next = Array.from(map.values());

    const nextGroups = resp?.class ?? [];
    groups.value = nextGroups.length ? (nextGroups.includes('') ? nextGroups : ['', ...nextGroups]) : [''];
    if (!groups.value.includes(activeGroup.value)) activeGroup.value = '';
    allChannels.value = next;
    channels.value = activeGroup.value === '' ? next : next.filter((ch) => ch.group === activeGroup.value);
  } catch {
    allChannels.value = [];
    channels.value = [];
  }
};

const changeSource = async (site: IptvSource): Promise<void> => {
  showSource.value = false;
  if (site.id === activeIptv.value) return;
  loading.value = true;
  try {
    await putIptvDefault(site.id);
    activeIptv.value = site.id;
    await loadChannels();
  } catch {
    // 切源失败：保持原源不变（sourceName 由 computed 随 activeIptv 恢复）
  } finally {
    loading.value = false;
    requestAnimationFrame(() => {
      if (channels.value.length) focusTo('ch-0');
      else focusTo('btn-source');
    });
  }
};

// 直播源/分类浮层：打开进浮层焦点，关闭回到触发按钮，back 统一关闭全部浮层
useTvOverlay({
  visible: showSource,
  openedId: 'src-0',
  closedId: 'btn-source',
  onClose: () => {
    showSource.value = false;
  },
});

useTvOverlay({
  visible: showGroup,
  openedId: 'grp-0',
  closedId: 'btn-group',
  onClose: () => {
    showGroup.value = false;
  },
});

onMounted(async () => {
  await Promise.all([loadSources(), loadChannels()]);
  loading.value = false;
  requestAnimationFrame(() => {
    if (channels.value.length) focusTo('ch-0');
    else focusTo('btn-source');
  });
});
</script>
