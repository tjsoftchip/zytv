<template>
  <div class="tv-music">
    <!-- 工具栏：搜索 + 源选择 -->
    <div class="tv-toolbar">
      <div v-focusable="{ id: 'btn-search' }" class="tv-chip" @click="openSearch">
        <t-icon name="search" />
        <span v-if="keyword">{{ keyword }}</span>
        <span v-else>{{ t('pages.music.searchPlaceholder') }}</span>
      </div>
      <div v-focusable="{ id: 'btn-favorites' }" class="tv-chip" @click="loadFavorites">
        <t-icon name="heart" />
        <span>{{ t('pages.music.favorites') }}</span>
      </div>
      <div v-focusable="{ id: 'btn-back-bang' }" class="tv-chip" @click="backToBang">
        <t-icon name="rollback" />
        <span>{{ t('pages.music.bangSection') }}</span>
      </div>
    </div>

    <!-- 歌单卡片网格（未搜索/未选歌单时显示） -->
    <div v-if="view === 'bang'" class="tv-bang-grid">
      <div v-for="group in BANG_GROUPS" :key="group.source" class="tv-bang-group">
        <div class="tv-bang-group__title">{{ group.label }}</div>
        <div class="tv-bang-group__list">
          <div
            v-for="(b, idx) in group.items"
            :key="`${b.source}-${b.id}`"
            v-focusable="{ id: `bang-${group.source}-${idx}` }"
            class="tv-bang-card"
            @click="loadBang(b.source, b.id)"
          >
            <div class="tv-bang-card__cover">
              <t-icon name="music" size="32px" />
            </div>
            <div class="tv-bang-card__name">{{ b.name }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- 歌曲列表 -->
    <div v-if="view === 'list'" class="tv-song-list">
      <div v-if="loading" class="tv-empty">{{ t('common.loading') }}</div>
      <div v-else-if="!songs.length" class="tv-empty">{{ t('common.empty') }}</div>
      <template v-else>
        <div
          v-for="(song, idx) in songs"
          :key="`${song.source}-${song.id}`"
          v-focusable="{ id: `song-${idx}` }"
          class="tv-song-row"
          :class="{ 'is-playing': playing?.id === song.id && playing?.source === song.source }"
          @click="playSong(song)"
        >
          <div class="tv-song-row__idx">{{ idx + 1 }}</div>
          <div class="tv-song-row__info">
            <div class="tv-song-row__name">{{ song.name }}</div>
            <div class="tv-song-row__singer">{{ song.singer }}</div>
          </div>
          <div class="tv-song-row__duration">{{ song.interval || '—' }}</div>
        </div>
      </template>
    </div>

    <!-- 底部播放条 -->
    <div v-if="playing" class="tv-player">
      <div class="tv-player__info">
        <div class="tv-player__name">{{ playing.name }}</div>
        <div class="tv-player__singer">{{ playing.singer }}</div>
      </div>
      <audio :src="audioUrl" controls autoplay class="tv-player__audio" @error="onAudioError" />
    </div>

    <!-- 搜索软键盘 -->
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
import { PREFIX_API } from '@shared/config/env';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { fetchMusicBang, fetchMusicPlaylists, fetchMusicSearch } from '@/api/music';
import { focusTo } from '@/tv/keymap';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

interface IMusicRow {
  id: string;
  name: string;
  singer: string;
  albumName?: string;
  interval?: string;
  source: string;
  picUrl?: string;
}

const { t } = useI18n();

const BANG_LIST = [
  { source: 'kw', id: '16', name: '热歌榜' },
  { source: 'kw', id: '17', name: '新歌榜' },
  { source: 'kw', id: '93', name: '飙升榜' },
  { source: 'kw', id: '158', name: '抖音热歌榜' },
  { source: 'kw', id: '104', name: '华语榜' },
  { source: 'kw', id: '182', name: '粤语榜' },
  { source: 'kw', id: '22', name: '欧美榜' },
  { source: 'kg', id: '8888', name: 'TOP500' },
  { source: 'kg', id: '6666', name: '飙升榜' },
  { source: 'kg', id: '49225', name: '80后热歌榜' },
  { source: 'kg', id: '49223', name: '90后热歌榜' },
  { source: 'kg', id: '59900', name: '轻音乐榜' },
  { source: 'kg', id: '59896', name: '摇滚榜' },
  { source: 'kg', id: '59899', name: '古典榜' },
  { source: 'kg', id: '51341', name: '民谣榜' },
  { source: 'kg', id: '33161', name: '古风榜' },
  { source: 'mg', id: '27553319', name: '新歌榜' },
  { source: 'mg', id: '27186466', name: '热歌榜' },
  { source: 'wy', id: '19723756', name: '飙升榜' },
  { source: 'wy', id: '3778678', name: '热歌榜' },
  { source: 'wy', id: '3779629', name: '新歌榜' },
  { source: 'wy', id: '6723173524', name: '网络热歌榜' },
  { source: 'wy', id: '71385702', name: 'ACG榜' },
] as const;

const PLATFORM_LABELS: Record<string, string> = {
  kw: '酷我音乐',
  kg: '酷狗音乐',
  mg: '咪咕音乐',
  wy: '网易云音乐',
};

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

const keyword = ref('');
const view = ref<'bang' | 'list'>('bang');
const loading = ref(false);
const songs = ref<IMusicRow[]>([]);
const playing = ref<IMusicRow | null>(null);
const audioUrl = ref('');
const autoSwitched = ref(false);
const showKeyboard = ref(false);

const openSearch = (): void => {
  showKeyboard.value = true;
};

const onSearchConfirm = async (text: string): Promise<void> => {
  keyword.value = text;
  if (!text.trim()) return;
  await doSearch(text.trim());
};

const doSearch = async (kw: string): Promise<void> => {
  loading.value = true;
  view.value = 'list';
  try {
    const resp: any = await fetchMusicSearch({ keyword: kw, pageNum: 1, pageSize: 50 });
    songs.value = resp?.list ?? [];
  } catch {
    songs.value = [];
  } finally {
    loading.value = false;
  }
};

const loadBang = async (source: string, bang: string): Promise<void> => {
  loading.value = true;
  view.value = 'list';
  try {
    const resp: any = await fetchMusicBang({ source, bang, pageSize: 50 });
    songs.value = resp?.list ?? [];
  } catch {
    songs.value = [];
  } finally {
    loading.value = false;
  }
};

const loadFavorites = async (): Promise<void> => {
  loading.value = true;
  view.value = 'list';
  try {
    const resp: any = await fetchMusicPlaylists();
    const fav = (resp?.playlists ?? []).find((p: { id: string }) => p.id === '__favorites__');
    songs.value = (fav?.songs ?? []).map((s: IMusicRow) => ({ ...s }));
  } catch {
    songs.value = [];
  } finally {
    loading.value = false;
  }
};

const backToBang = (): void => {
  view.value = 'bang';
  songs.value = [];
  playing.value = null;
  audioUrl.value = '';
};

const playSong = (song: IMusicRow): void => {
  playing.value = song;
  autoSwitched.value = false;
  const resolve = '';
  audioUrl.value = `${PREFIX_API}/v1/music/stream?source=${encodeURIComponent(song.source)}&id=${encodeURIComponent(song.id)}${resolve}`;
};

const onAudioError = (): void => {
  const failed = playing.value;
  if (failed && !autoSwitched.value) {
    autoSwitched.value = true;
    // 自动换源：用歌名搜索其他源
    fetchMusicSearch({ keyword: failed.name, pageNum: 1, pageSize: 20 })
      .then((resp: any) => {
        const list: IMusicRow[] = resp?.list ?? [];
        const candidate = list.find((s) => s.source !== failed.source && s.id !== failed.id);
        if (candidate) {
          playSong(candidate);
          return;
        }
        playing.value = null;
        audioUrl.value = '';
      })
      .catch(() => {
        playing.value = null;
        audioUrl.value = '';
      });
    return;
  }
  playing.value = null;
  audioUrl.value = '';
};

onMounted(() => {
  // TV 页面挂载后自动聚焦到搜索按钮
  setTimeout(focusTo, 100, 'btn-search');
});
</script>
<style lang="less" scoped>
.tv-music {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.tv-toolbar {
  display: flex;
  gap: 12px;
  padding: 12px 16px;
  flex-shrink: 0;
}

.tv-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-radius: 20px;
  background: var(--tv-bg-card);
  cursor: pointer;
  font-size: 14px;
  transition: background 0.2s;

  &.tv-focused {
    background: var(--tv-brand-color);
    color: #fff;
  }
}

.tv-bang-grid {
  flex: 1;
  overflow-y: auto;
  padding: 0 16px 16px;
}

.tv-bang-group {
  margin-bottom: 20px;

  &__title {
    font-size: 16px;
    font-weight: 600;
    margin-bottom: 12px;
    color: var(--tv-text-primary);
  }

  &__list {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
}

.tv-bang-card {
  width: 120px;
  cursor: pointer;
  border-radius: 8px;
  overflow: hidden;
  transition: transform 0.2s;

  &.tv-focused {
    transform: scale(1.08);
    outline: 2px solid var(--tv-brand-color);
    outline-offset: 2px;
  }

  &__cover {
    height: 120px;
    background: linear-gradient(135deg, var(--tv-brand-color-light), var(--tv-brand-color-light-2));
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--tv-brand-color);
  }

  &__name {
    padding: 8px;
    font-size: 13px;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.tv-song-list {
  flex: 1;
  overflow-y: auto;
  padding: 0 16px;
}

.tv-song-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s;

  &.tv-focused {
    background: var(--tv-bg-card-hover);
  }

  &.is-playing {
    background: var(--tv-brand-color-light);
  }

  &__idx {
    width: 32px;
    text-align: center;
    font-size: 14px;
    color: var(--tv-text-secondary);
  }

  &__info {
    flex: 1;
    min-width: 0;
  }

  &__name {
    font-size: 15px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &__singer {
    font-size: 12px;
    color: var(--tv-text-secondary);
    margin-top: 2px;
  }

  &__duration {
    font-size: 13px;
    color: var(--tv-text-secondary);
    flex-shrink: 0;
  }
}

.tv-player {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 16px;
  border-top: 1px solid var(--tv-border);
  flex-shrink: 0;
  background: var(--tv-bg-card);

  &__info {
    min-width: 160px;
  }

  &__name {
    font-size: 14px;
    font-weight: 600;
  }

  &__singer {
    font-size: 12px;
    color: var(--tv-text-secondary);
  }

  &__audio {
    flex: 1;
    height: 36px;
  }
}

.tv-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 200px;
  font-size: 16px;
  color: var(--tv-text-secondary);
}
</style>
