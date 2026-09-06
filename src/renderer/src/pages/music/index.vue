<template>
  <div class="music-page view-container">
    <!-- 左侧导航（对齐影视播放页排版）：源列表导航 + 顶部过滤；数据导入已在"数据配置"页完成 -->
    <div class="music-sidebar">
      <common-nav :list="navList" :active="activeNav" search class="sidebar" @change="onNavChange" />
    </div>

    <div class="content">
      <!-- 搜索区（固定顶部） -->
      <div class="header">
        <t-input
          v-model="state.keyword"
          class="search-input"
          :placeholder="$t('pages.music.searchPlaceholder')"
          clearable
          @enter="handleSearch"
        >
          <template #prefix-icon>
            <search-icon />
          </template>
        </t-input>
        <t-button theme="primary" :loading="state.loading" @click="handleSearch">
          {{ $t('common.search') }}
        </t-button>
      </div>

      <!-- 可滚动区：歌单面板 + 搜索结果（player 固定底部） -->
      <div class="scroll-area">
        <!-- 未搜索时展示热门歌单（主界面歌单入口，按平台分组展示） -->
        <div v-if="!state.searched && !state.list.length" class="bang-section">
          <div class="bang-section__title">{{ $t('pages.music.bangSection') }}</div>
          <t-collapse default-expand-all>
            <t-collapse-panel
              v-for="group in BANG_GROUPS"
              :key="group.source"
              :value="group.source"
              :header="group.label"
            >
              <div class="bang-section__list">
                <div
                  v-for="b in group.items"
                  :key="`${b.source}-${b.id}`"
                  class="bang-card"
                  @click="loadBang(b.source, b.id)"
                >
                  <div class="bang-card__cover">
                    <t-icon name="music" size="28px" />
                  </div>
                  <div class="bang-card__name">{{ b.name }}</div>
                </div>
              </div>
            </t-collapse-panel>
          </t-collapse>
        </div>

        <!-- 结果区（歌曲列表，支持多选批量操作） -->
        <div class="body">
          <div v-if="selectedRowKeys.length" class="batch-actions">
            <span class="batch-actions__count">{{ selectedRowKeys.length }} {{ $t('common.selected') }}</span>
            <t-button theme="default" size="small" @click="batchAddToQueue">
              <t-icon name="queue" /> {{ $t('pages.music.addToQueue') }}
            </t-button>
            <t-button theme="default" size="small" @click="batchCollect">
              <t-icon name="heart" /> {{ $t('pages.music.collect') }}
            </t-button>
          </div>
          <t-table
            :data="state.list"
            row-key="id"
            :columns="COLUMNS"
            size="medium"
            :loading="state.loading"
            :pagination="state.pagination"
            :empty="$t('common.empty')"
            :selected-row-keys="selectedRowKeys"
            :row-selection="{ type: 'multiple' }"
            @page-change="handlePageChange"
            @select-change="onSelectChange"
          >
            <template #name="{ row }">
              <t-link theme="primary" @click="player.play(row)">{{ row.name }}</t-link>
            </template>
            <template #singer="{ row }">{{ row.singer }}</template>
            <template #albumName="{ row }">{{ row.albumName || '—' }}</template>
            <template #source="{ row }">{{ sourceNameOf(row.source) }}</template>
            <template #interval="{ row }">{{ row.interval || '—' }}</template>
            <template #op="{ row }">
              <t-space size="small">
                <t-link theme="primary" @click="player.play(row)">{{ $t('common.play') }}</t-link>
                <t-link theme="primary" @click="handleDownload(row)">{{ $t('common.download') }}</t-link>
                <t-link theme="primary" @click="handleAddToKtv(row)">{{ $t('pages.music.addToKtv') }}</t-link>
                <t-link v-if="activeNav === FAVORITES_NAV" theme="danger" @click="handleUncollect(row)">
                  {{ $t('pages.music.uncollect') }}
                </t-link>
                <template v-else>
                  <t-link @click="handleLyric(row)">{{ $t('common.lyric') }}</t-link>
                  <t-link theme="primary" @click="handleCollect(row)">{{ $t('pages.music.collect') }}</t-link>
                </template>
              </t-space>
            </template>
          </t-table>
        </div>
      </div>

      <!-- 底部迷你播放条（固定底部，驱动 GlobalAudio；点击跳转独立播放页） -->
      <div v-if="player.current" class="player">
        <div class="player__meta" style="cursor: pointer" @click="router.push('/music/player')">
          <div class="player__name">{{ player.current.name }}</div>
          <div class="player__singer">{{ player.current.singer }}</div>
        </div>
        <t-select
          v-if="resolveOptions.length"
          v-model="player.resolveSource"
          class="player__resolve"
          size="small"
          :placeholder="$t('pages.music.resolveSource')"
          @change="player.setResolveSource"
        >
          <t-option :label="$t('pages.music.resolveDefault')" value="" />
          <t-option v-for="s in resolveOptions" :key="s.id" :label="s.name" :value="s.id" />
        </t-select>
        <t-radio-group
          v-model="player.playLocation"
          variant="default-filled"
          size="small"
          class="player__location"
          @change="(val: any) => player.setPlayLocation(val as 'local' | 'server')"
        >
          <t-radio-button value="local">{{ $t('pages.music.playLocation.local') }}</t-radio-button>
          <t-radio-button value="server">{{ $t('pages.music.playLocation.server') }}</t-radio-button>
        </t-radio-group>
        <t-space size="small" class="player__controls">
          <t-button theme="default" variant="text" size="small" @click="cyclePlayMode">
            <t-icon :name="playModeIcon" />
          </t-button>
          <t-button theme="default" variant="text" size="small" @click="player.prev()">
            <t-icon name="chevron-left-double" />
          </t-button>
          <t-button theme="primary" variant="text" size="small" @click="player.togglePlay()">
            <t-icon :name="player.isPlaying ? 'pause' : 'play'" />
          </t-button>
          <t-button theme="default" variant="text" size="small" @click="player.next()">
            <t-icon name="chevron-right-double" />
          </t-button>
          <t-button theme="default" variant="text" size="small" @click="player.togglePlaylist()">
            <t-icon name="queue" />
            <t-badge v-if="player.queue.length" :count="player.queue.length" size="small" />
          </t-button>
        </t-space>
      </div>
    </div>

    <!-- 歌词浮层 -->
    <t-dialog
      v-model:visible="state.lyricVisible"
      :header="state.lyricSong ? state.lyricSong.name : ''"
      width="480px"
      :footer="false"
    >
      <pre class="music-lyric">{{ state.lyricText || $t('pages.music.noLyric') }}</pre>
    </t-dialog>

    <!-- 播放列表抽屉 -->
    <t-drawer v-model:visible="player.showPlaylist" :header="$t('pages.music.playlist')" :size="360" placement="right">
      <div v-if="!player.queue.length" class="playlist-empty">{{ $t('common.empty') }}</div>
      <template v-else>
        <div class="playlist-actions">
          <t-button theme="default" size="small" @click="player.clearQueue()">
            {{ $t('common.clear') }}
          </t-button>
          <t-button theme="primary" size="small" @click="player.setQueue(player.queue, true)">
            {{ $t('common.play') }}
          </t-button>
        </div>
        <div class="playlist-list">
          <div
            v-for="(song, idx) in player.queue"
            :key="`${song.source}-${song.id}-${idx}`"
            class="playlist-item"
            :class="{ 'is-active': player.current?.id === song.id && player.current?.source === song.source }"
            @click="player.play(song)"
          >
            <div class="playlist-item__info">
              <div class="playlist-item__name">{{ song.name }}</div>
              <div class="playlist-item__singer">{{ song.singer }}</div>
            </div>
            <t-button theme="default" variant="text" size="small" @click.stop="player.removeFromQueue(idx)">
              <t-icon name="close" size="16px" />
            </t-button>
          </div>
        </div>
      </template>
    </t-drawer>
  </div>
</template>
<script setup lang="ts">
import { PREFIX_API } from '@shared/config/env';
import { musicSongKey } from '@shared/types/music';
import { SearchIcon } from 'tdesign-icons-vue-next';
import { MessagePlugin } from 'tdesign-vue-next';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import {
  addMusicPlaylistSong,
  downloadMusicToKtv,
  fetchMusicBang,
  fetchMusicLyric,
  fetchMusicPlaylists,
  fetchMusicSearch,
  fetchMusicSources,
  removeMusicPlaylistSongs,
} from '@/api/music';
import CommonNav from '@/components/common-nav/index.vue';
import { t } from '@/locales';
import { useKtvQueueStore, useMusicPlayerStore } from '@/store';

const player = useMusicPlayerStore();
const ktvQueue = useKtvQueueStore();
const router = useRouter();
const selectedRowKeys = ref<(string | number)[]>([]);

/** 播放模式图标映射 */
const playModeIcon = computed(() =>
  player.playMode === 'single' ? 'redo' : player.playMode === 'shuffle' ? 'shuffle' : 'swap',
);

/** 切换播放模式：顺序 → 单曲循环 → 随机 → 顺序 */
const cyclePlayMode = (): void => {
  const modes: Array<'order' | 'single' | 'shuffle'> = ['order', 'single', 'shuffle'];
  const idx = modes.indexOf(player.playMode);
  player.playMode = modes[(idx + 1) % modes.length];
  MessagePlugin.success(t(`pages.music.playMode.${player.playMode}`));
};

interface IMusicRow {
  id: string;
  name: string;
  singer: string;
  albumName?: string;
  interval?: string;
  source: string;
  picUrl?: string;
}

interface ISourceMeta {
  id: string;
  name: string;
  implemented: boolean;
}

/** 主界面热门歌单（kw/kg/mg/wy 常见榜单，songmid 语义即榜单歌曲 id） */
const BANG_LIST = [
  // kw 酷我
  { source: 'kw', id: '16', name: '热歌榜' },
  { source: 'kw', id: '17', name: '新歌榜' },
  { source: 'kw', id: '93', name: '飙升榜' },
  { source: 'kw', id: '158', name: '抖音热歌榜' },
  { source: 'kw', id: '104', name: '华语榜' },
  { source: 'kw', id: '182', name: '粤语榜' },
  { source: 'kw', id: '22', name: '欧美榜' },
  { source: 'kw', id: '184', name: '韩语榜' },
  { source: 'kw', id: '183', name: '日语榜' },
  { source: 'kw', id: '26', name: '怀旧榜' },
  // kg 酷狗
  { source: 'kg', id: '8888', name: 'TOP500' },
  { source: 'kg', id: '6666', name: '飙升榜' },
  { source: 'kg', id: '23784', name: '网络榜' },
  { source: 'kg', id: '52144', name: '抖音热歌榜' },
  { source: 'kg', id: '49225', name: '80后热歌榜' },
  { source: 'kg', id: '49223', name: '90后热歌榜' },
  { source: 'kg', id: '49224', name: '00后热歌榜' },
  { source: 'kg', id: '33165', name: '粤语金曲榜' },
  { source: 'kg', id: '33166', name: '欧美金曲榜' },
  { source: 'kg', id: '59900', name: '轻音乐榜' },
  { source: 'kg', id: '59896', name: '摇滚榜' },
  { source: 'kg', id: '59895', name: 'R&B榜' },
  { source: 'kg', id: '59899', name: '古典榜' },
  { source: 'kg', id: '51341', name: '民谣榜' },
  { source: 'kg', id: '33161', name: '古风榜' },
  // mg 咪咕
  { source: 'mg', id: '27553319', name: '新歌榜' },
  { source: 'mg', id: '27186466', name: '热歌榜' },
  { source: 'mg', id: '27553408', name: '原创榜' },
  // wy 网易
  { source: 'wy', id: '19723756', name: '飙升榜' },
  { source: 'wy', id: '3778678', name: '热歌榜' },
  { source: 'wy', id: '3779629', name: '新歌榜' },
  { source: 'wy', id: '2884035', name: '原创榜' },
  { source: 'wy', id: '6723173524', name: '网络热歌榜' },
  { source: 'wy', id: '5059633707', name: '摇滚榜' },
  { source: 'wy', id: '5059642708', name: '国风榜' },
  { source: 'wy', id: '5059661515', name: '民谣榜' },
  { source: 'wy', id: '71385702', name: 'ACG榜' },
] as const;

const PLATFORM_LABELS: Record<string, string> = {
  kw: '酷我音乐',
  kg: '酷狗音乐',
  mg: '咪咕音乐',
  wy: '网易云音乐',
};

/** 按平台分组的歌单列表（collapse 面板数据源） */
const BANG_GROUPS = computed(() => {
  const groups = new Map<string, (typeof BANG_LIST)[number][]>();
  for (const item of BANG_LIST) {
    const arr = groups.get(item.source) ?? [];
    arr.push(item);
    groups.set(item.source, arr);
  }
  return Array.from(groups.entries()).map(([source, items]) => ({
    source,
    label: PLATFORM_LABELS[source] ?? source.toUpperCase(),
    items,
  }));
});

/** 左侧导航：'__fav__'=我的收藏（自定义歌单视图）；''=全部源；其余=本源 */
const FAVORITES_NAV = '__fav__' as const;
const activeNav = ref('');
const navList = computed(() => [
  { id: FAVORITES_NAV, name: t('pages.music.favorites') },
  { id: '', name: t('pages.music.allSource') },
  ...state.sources.filter((s) => s.implemented).map((s) => ({ id: s.id, name: s.name })),
]);

const COLUMNS = [
  { colKey: 'name', title: t('common.name'), ellipsis: true, minWidth: 160 },
  { colKey: 'singer', title: t('common.singer'), ellipsis: true, minWidth: 120 },
  { colKey: 'albumName', title: t('common.album'), ellipsis: true, minWidth: 140 },
  { colKey: 'source', title: t('pages.music.sourceLabel'), width: 110 },
  { colKey: 'interval', title: t('common.duration'), width: 90 },
  { colKey: 'op', title: t('common.operate'), width: 120, align: 'center' },
];

/** 源 id → 展示名（全站聚合结果按来源区分） */
const sourceNameOf = (id: string): string => state.sources.find((s) => s.id === id)?.name ?? id;

const state = reactive({
  keyword: '',
  searched: false,
  list: [] as IMusicRow[],
  loading: false,
  sources: [] as ISourceMeta[],
  pagination: { defaultCurrent: 1, defaultPageSize: 20, current: 1, pageSize: 20, total: 0 },
  lyricVisible: false,
  lyricSong: null as IMusicRow | null,
  lyricText: '',
});

/** 可选播放解析源（lx userApi 聚合源；'' = 用歌曲自身搜索源解析） */
const resolveOptions = ref<Array<{ id: string; name: string }>>([]);

const onNavChange = (id: string): void => {
  activeNav.value = id;
  if (id === FAVORITES_NAV) {
    void loadFavorites();
    return;
  }
  if (state.keyword.trim()) {
    void handleSearch();
    return;
  }
  // 无关键词（如点"全部源"）：清空结果并回到初始"热门歌单"视图，避免界面卡死在空列表
  state.searched = false;
  state.list = [];
  state.pagination.total = 0;
};

const handleSearch = async (): Promise<void> => {
  const keyword = state.keyword.trim();
  if (!keyword) return;
  state.searched = true;
  state.loading = true;
  try {
    const resp: any = await fetchMusicSearch({
      keyword,
      source: activeNav.value || undefined,
      pageNum: state.pagination.current,
      pageSize: state.pagination.pageSize,
    });
    state.list = resp?.list ?? [];
    state.pagination.total = resp?.total ?? state.list.length;
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    state.loading = false;
  }
};

/** 加载主界面热门歌单（kw/kg/mg/wy 榜单）歌曲列表 */
const loadBang = async (source: string, bang: string): Promise<void> => {
  state.loading = true;
  state.searched = true;
  try {
    const resp: any = await fetchMusicBang({ source, bang, pageSize: 20 });
    state.list = resp?.list ?? [];
    state.pagination.total = resp?.total ?? state.list.length;
  } catch (error) {
    // 失败时复位视图，让"热门歌单"卡片区重新可见，可再次点击
    state.searched = false;
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    state.loading = false;
  }
};

/** 收藏当前行歌曲到"我的收藏"（source:id 去重，重复时提示） */
const handleCollect = async (row: IMusicRow): Promise<void> => {
  try {
    const resp: any = await addMusicPlaylistSong({
      song: {
        id: row.id,
        name: row.name,
        singer: row.singer,
        albumName: row.albumName,
        interval: row.interval,
        source: row.source,
      },
    });
    MessagePlugin.success(resp?.added ? t('pages.music.collectDone') : t('pages.music.collectDuplicated'));
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

/** 从"我的收藏"移除当前行歌曲 */
const handleUncollect = async (row: IMusicRow): Promise<void> => {
  try {
    await removeMusicPlaylistSongs({ keys: [musicSongKey({ source: row.source, id: row.id })] });
    MessagePlugin.success(t('common.success'));
    await loadFavorites();
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

/** 加载"我的收藏"歌单歌曲列表 */
const loadFavorites = async (): Promise<void> => {
  state.loading = true;
  state.searched = true;
  try {
    const resp: any = await fetchMusicPlaylists();
    const playlists = resp?.playlists ?? [];
    const fav = playlists.find((p: { id: string }) => p.id === '__favorites__');
    state.list = (fav?.songs ?? []).map((s: IMusicRow) => ({ ...s }));
    state.pagination.total = state.list.length;
  } catch (error) {
    // 失败时复位视图，回到歌单入口，可再次点击
    state.searched = false;
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    state.loading = false;
  }
};

/** 自动换源：播放失败时按歌名全站搜索，优先选非 kw 源（仅尝试一次） */
let autoSwitchLock = false;
const autoSwitchSource = async (song: IMusicRow): Promise<void> => {
  if (autoSwitchLock) return;
  autoSwitchLock = true;
  try {
    const resp: any = await fetchMusicSearch({ keyword: song.name, pageNum: 1, pageSize: 50 });
    const list: IMusicRow[] = resp?.list ?? [];
    const candidates = list
      .filter((s) => s.source !== song.source && s.id !== song.id)
      .sort((a, b) => (a.source === 'kw' ? 1 : 0) - (b.source === 'kw' ? 1 : 0));
    if (candidates[0]) {
      MessagePlugin.success(`${t('pages.music.autoSwitchDone')}: ${sourceNameOf(candidates[0].source)}`);
      player.play(candidates[0]);
      return;
    }
    MessagePlugin.warning(`${t('pages.music.autoSwitchNone')}: ${song.name}`);
  } catch (error) {
    MessagePlugin.warning(`${t('pages.music.autoSwitchNone')}: ${(error as Error).message}`);
  } finally {
    autoSwitchLock = false;
  }
};

// GlobalAudio error 事件通过 store.onError() 触发时，尝试自动换源
// store.onError 默认切下一首；这里拦截并执行更智能的换源逻辑
watch(
  () => player.current,
  (cur, prev) => {
    // current 被清空（onError 切下一首失败）且有上一首 → 提示
    if (!cur && prev) {
      MessagePlugin.error(t('pages.music.playFailed'));
    }
  },
);

const handleLyric = async (row: IMusicRow): Promise<void> => {
  state.lyricSong = row;
  state.lyricText = '';
  state.lyricVisible = true;
  try {
    const resp: any = await fetchMusicLyric({ source: row.source, id: row.id });
    state.lyricText = resp?.lyric ?? '';
  } catch (error) {
    state.lyricText = '';
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

const fetchSources = async (): Promise<void> => {
  try {
    const resp: any = await fetchMusicSources();
    const builtin = resp?.builtin ?? [];
    const customRaw: Array<{ id: string; name: string; type?: string; isActive?: boolean }> = resp?.custom ?? [];
    state.sources = [
      ...builtin,
      ...customRaw.map((s) => ({
        id: s.id,
        name: s.name,
        implemented: !!s.isActive,
      })),
    ];
    // 解析源下拉：启用的 lx userApi 聚合源 + MusicFree 插件源（均有取流能力；'' 表示默认用歌曲自身搜索源）
    resolveOptions.value = customRaw
      .filter((s) => (s.type === 'userApi' || s.type === 'musicfree') && s.isActive)
      .map((s) => ({ id: s.id, name: s.name }));
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

const handlePageChange = (curr: { current: number; pageSize: number }): void => {
  state.pagination.current = curr.current;
  state.pagination.pageSize = curr.pageSize;
  selectedRowKeys.value = [];
  if (state.keyword) void handleSearch();
};

/** 多选变更回调 */
const onSelectChange = (keys: (string | number)[]): void => {
  selectedRowKeys.value = keys;
};

/** 批量加入播放队列 */
const batchAddToQueue = (): void => {
  const selected = state.list.filter((s) => selectedRowKeys.value.includes(s.id));
  let added = 0;
  for (const song of selected) {
    if (player.enqueue(song)) added++;
  }
  MessagePlugin.success(`${t('pages.music.addToQueue')} +${added}`);
  selectedRowKeys.value = [];
};

/** 批量收藏 */
const batchCollect = async (): Promise<void> => {
  const selected = state.list.filter((s) => selectedRowKeys.value.includes(s.id));
  let added = 0;
  for (const song of selected) {
    try {
      const resp: any = await addMusicPlaylistSong({
        song: {
          id: song.id,
          name: song.name,
          singer: song.singer,
          albumName: song.albumName,
          interval: song.interval,
          source: song.source,
        },
      });
      if (resp?.added) added++;
    } catch {
      /* 跳过单曲失败 */
    }
  }
  MessagePlugin.success(`${t('pages.music.collectDone')} +${added}`);
  selectedRowKeys.value = [];
};

/** 下载歌曲（通过 stream 代理获取音频流，创建 <a download> 触发浏览器下载） */
const handleDownload = async (row: IMusicRow): Promise<void> => {
  const url = `${PREFIX_API}/v1/music/stream?source=${encodeURIComponent(row.source)}&id=${encodeURIComponent(row.id)}`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const blob = await resp.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `${row.singer ? `${row.singer} - ` : ''}${row.name}.mp3`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(blobUrl);
    MessagePlugin.success(`${t('common.download')}: ${row.name}`);
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

/** 加入KTV点歌（加入 ktvQueue 队列，配置了 KTV 曲库目录则同时下载音频文件） */
const handleAddToKtv = async (row: IMusicRow): Promise<void> => {
  const hash = musicSongKey(row);
  const idx = ktvQueue.enqueue({ hash, title: row.name, artist: row.singer });
  if (idx < 0) {
    MessagePlugin.info(t('pages.music.collectDuplicated'));
    return;
  }
  MessagePlugin.success(`${t('pages.music.addToKtv')}: ${row.name}`);
  // 异步下载到 KTV 曲库（不阻塞队列加入提示；后端会检查 ktvLibraryPath 未配置时直接跳过）
  try {
    const resp: any = await downloadMusicToKtv({
      source: row.source,
      id: row.id,
      filename: `${row.singer ? `${row.singer} - ` : ''}${row.name}.mp3`,
    });
    if (resp?.path) {
      MessagePlugin.success(`${t('common.download')}: ${resp.path}`);
    }
  } catch (error) {
    // 下载失败不影响已加入队列；静默提示（ktvLibraryPath 未配置时后端返回 code:-1）
    console.warn('KTV download failed:', (error as Error).message);
  }
};

onMounted(() => {
  fetchSources();
  // 注册自动换源回调：播放失败时由 GlobalAudio → store.onError → 自动按歌名搜索换源
  player.onErrorCallback((failed) => void autoSwitchSource(failed as IMusicRow));
});
</script>
<style lang="less" scoped>
.music-page {
  height: 100%;
  display: flex;
  gap: var(--td-size-3);
  overflow: hidden;

  .music-sidebar {
    flex-shrink: 0;
    border-right: 1px solid var(--td-component-border);
    transition: width 0.25s ease-in-out;

    // 宽度跟随 common-nav 内容收缩（折叠后 .nav-sub 为 0 宽，sidebar 同步收归）
    :deep(.common-nav) {
      width: auto;
    }
  }

  .content {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--td-size-3);
    overflow: hidden;

    .header {
      display: flex;
      align-items: center;
      gap: var(--td-size-3);
      flex-grow: 0;

      .search-input {
        flex: 1;
      }
    }

    .scroll-area {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: var(--td-size-3);
    }

    .body {
      flex-shrink: 0;
    }

    .batch-actions {
      display: flex;
      align-items: center;
      gap: var(--td-size-3);
      padding: var(--td-size-2) 0;

      &__count {
        font-size: 13px;
        color: var(--td-text-color-secondary);
      }
    }

    .bang-section {
      flex-grow: 0;

      &__title {
        font-size: 15px;
        font-weight: 600;
        margin-bottom: var(--td-size-3);
      }

      &__list {
        display: flex;
        gap: var(--td-size-4);
      }

      .bang-card {
        width: 140px;
        cursor: pointer;

        &__cover {
          height: 140px;
          border-radius: var(--td-radius-medium);
          background: linear-gradient(160deg, var(--td-brand-color-light), var(--td-brand-color-light-2));
          display: flex;
          align-items: center;
          justify-content: center;
          color: var(--td-brand-color);
        }

        &__name {
          margin-top: var(--td-size-2);
          font-size: 13px;
          font-weight: 500;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        &__source {
          font-size: 12px;
          color: var(--td-text-color-secondary);
        }
      }
    }

    .player {
      display: flex;
      align-items: center;
      gap: var(--td-size-4);
      padding: var(--td-comp-paddingTB-s) var(--td-comp-paddingLR-s);
      border-top: 1px solid var(--td-component-border);
      flex-grow: 0;

      &__meta {
        min-width: 160px;
      }
      &__name {
        font-size: 14px;
        font-weight: 600;
      }
      &__singer {
        font-size: 12px;
        color: var(--td-text-color-secondary);
      }
      &__resolve {
        width: 150px;
      }
      &__location {
        flex-shrink: 0;
      }
      &__audio {
        flex: 1;
        height: 40px;
      }
    }
  }

  .music-lyric {
    max-height: 480px;
    overflow: auto;
    white-space: pre-wrap;
    font-size: 13px;
    line-height: 2;
    color: var(--td-text-color-primary);
  }

  .playlist-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 120px;
    color: var(--td-text-color-secondary);
    font-size: 14px;
  }

  .playlist-actions {
    display: flex;
    gap: var(--td-size-3);
    margin-bottom: var(--td-size-3);
  }

  .playlist-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .playlist-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--td-size-2) var(--td-size-3);
    border-radius: var(--td-radius-small);
    cursor: pointer;
    transition: background 0.15s;

    &:hover {
      background: var(--td-bg-color-container-hover);
    }

    &.is-active {
      background: var(--td-brand-color-light);
      color: var(--td-brand-color);
    }

    &__info {
      flex: 1;
      min-width: 0;
    }

    &__name {
      font-size: 13px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    &__singer {
      font-size: 11px;
      color: var(--td-text-color-secondary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
}
</style>
