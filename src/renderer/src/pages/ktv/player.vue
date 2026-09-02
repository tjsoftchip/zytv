<template>
  <div class="ktv-player">
    <div class="player-header">
      <t-button variant="text" shape="square" @click="goBack">
        <template #icon><rollback-icon /></template>
      </t-button>
      <span class="song-name">{{ songTitle }}</span>
      <span class="spacer" />
      <!-- 人声/伴奏切换 -->
      <t-radio-group v-model="trackMode" variant="default-filled" size="small">
        <t-radio-button value="instrumental">伴奏</t-radio-button>
        <t-radio-button value="vocals">人声</t-radio-button>
        <t-radio-button value="original">原曲</t-radio-button>
      </t-radio-group>
      <span class="spacer" />
      <span class="shift-control">
        变调
        <t-select v-model="keyOffset" class="shift-select" :options="keyOptions" size="small" />
      </span>
      <span class="shift-control">
        变速
        <t-select v-model="tempo" class="shift-select" :options="tempoOptions" size="small" />
      </span>
      <audio ref="audioRef" :src="audioSrc" controls autoplay @timeupdate="onTimeUpdate" @ended="onEnded" />
    </div>

    <!-- 歌词区 -->
    <div ref="lyricsRef" class="lyrics-area" @click="togglePlay">
      <div class="lyrics-scroll">
        <div
          v-for="(seg, idx) in segments"
          :key="idx"
          class="lyric-line"
          :class="{ active: isActiveSegment(idx), past: isPastSegment(idx) }"
        >
          <template v-if="seg.words.length > 1">
            <span
              v-for="(word, widx) in seg.words"
              :key="widx"
              class="lyric-word"
              :class="{ 'word-active': isActiveWord(word) }"
            >
              {{ word.word }}&nbsp;
            </span>
          </template>
          <template v-else>
            {{ seg.text }}
          </template>
        </div>
        <div v-if="!segments.length" class="lyrics-empty">{{ emptyHint }}</div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { PREFIX_API } from '@shared/config/env';
import { RollbackIcon } from 'tdesign-icons-vue-next';
import { MessagePlugin } from 'tdesign-vue-next';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { fetchKtvSongs } from '@/api/ktv';

const route = useRoute();
const router = useRouter();

const hash = computed(() => String(route.query.hash ?? ''));
const directUrl = computed(() => String(route.query.url ?? ''));
const songTitle = ref(String(route.query.title ?? 'KTV'));

const audioRef = ref<HTMLAudioElement | null>(null);
const lyricsRef = ref<HTMLElement | null>(null);

const currentTime = ref(0);
const playing = ref(true);
const segments = ref<
  Array<{ text: string; start: number; end: number; words: Array<{ word: string; start: number; end: number }> }>
>([]);

const trackMode = ref<'instrumental' | 'vocals' | 'original'>('instrumental');
const keyOffset = ref(0);
const tempo = ref(1);

const keyOptions = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((v) => ({
  label: v === 0 ? '0' : `${v > 0 ? '+' : ''}${v}`,
  value: v,
}));
const tempoOptions = [0.8, 0.9, 1.0, 1.1, 1.2, 1.3].map((v) => ({ label: `${v.toFixed(1)}x`, value: v }));

const songPath = ref('');

// 直链模式：CMS __ktvplayer__ 传入的 url 直接作为播放源（纯原曲，无分析）
const audioSrc = computed(() => {
  if (directUrl.value) return directUrl.value;
  if (!songPath.value) return '';
  return `${PREFIX_API}/v1/file/stream?path=${encodeURIComponent(songPath.value)}`;
});

const emptyHint = '暂未加载歌词，点击播放原曲';

onMounted(async () => {
  if (!directUrl.value) {
    await loadSong();
  } else {
    // 直链模式走原曲
    trackMode.value = 'original';
  }
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange);
});

const onVisibilityChange = () => {
  if (document.hidden) {
    audioRef.value?.pause();
    playing.value = false;
  }
};

const loadSong = async () => {
  try {
    const resp = await fetchKtvSongs({ pageNum: 1, pageSize: 30 });
    const song = (resp?.list ?? []).find((item: any) => item.id === hash.value);
    if (!song) {
      MessagePlugin.warning('歌曲未找到');
      return;
    }
    songPath.value = song.path;
    songTitle.value = song.title || songTitle.value;
    if (song.noStems) trackMode.value = 'original';
  } catch (error) {
    console.error('Failed to load song:', error);
    MessagePlugin.error(`加载失败: ${(error as Error).message}`);
  }
};

const onTimeUpdate = (e: Event) => {
  currentTime.value = (e.target as HTMLAudioElement).currentTime;
};

const onEnded = () => {
  playing.value = false;
};

const togglePlay = () => {
  if (!audioRef.value) return;
  if (playing.value) {
    audioRef.value.pause();
  } else {
    void audioRef.value.play();
  }
  playing.value = !playing.value;
};

const isActiveSegment = (idx: number): boolean => {
  const seg = segments.value[idx];
  if (!seg) return false;
  return currentTime.value >= seg.start && currentTime.value < seg.end;
};

const isPastSegment = (idx: number): boolean => {
  const seg = segments.value[idx];
  return seg ? currentTime.value >= seg.end : false;
};

const isActiveWord = (word: any): boolean => currentTime.value >= word.start && currentTime.value < word.end;

/** 活跃歌词行滚动到可视区中央 */
const scrollToActiveLine = () => {
  const container = lyricsRef.value;
  if (!container) return;
  const activeEl = container.querySelector('.lyric-line.active');
  activeEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
};

watch(currentTime, scrollToActiveLine);

const goBack = () => router.back();
</script>
<style scoped>
.ktv-player {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: linear-gradient(160deg, #0b1020 0%, #151b2e 60%, #1c2440 100%);
  color: #e8eaf0;
}

.player-header {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 20px;
  background: rgba(0, 0, 0, 0.3);
}

.song-name {
  font-size: 18px;
  font-weight: 600;
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spacer {
  flex: 1;
}

.shift-control {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: #b8c0d0;
}

.shift-select {
  width: 84px;
}

.lyrics-area {
  flex: 1;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.lyrics-scroll {
  width: min(860px, 90vw);
  padding: 40px 0;
  text-align: center;
}

.lyric-line {
  font-size: 30px;
  line-height: 1.9;
  color: rgba(232, 234, 240, 0.32);
  transition:
    color 0.25s ease,
    transform 0.25s ease;
}

.lyric-line.past {
  color: rgba(232, 234, 240, 0.2);
  transform: scale(0.97);
}

.lyric-line.active {
  color: #ffffff;
  transform: scale(1.05);
  text-shadow: 0 0 18px rgba(255, 255, 255, 0.35);
}

.lyric-word {
  transition: color 0.2s ease;
}

.lyric-word.word-active {
  color: #4fc3f7;
}

.lyrics-empty {
  color: rgba(232, 234, 240, 0.4);
  font-size: 16px;
}
</style>
