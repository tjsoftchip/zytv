<template>
  <div class="tv-score-rank">
    <div class="tv-toolbar">
      <div class="tv-chip tv-chip--title">
        <t-icon name="chart-bar" />
        <span>{{ t('pages.ktv.rank') }}</span>
      </div>

      <!-- 时间范围切换：今日 / 本周 / 总榜 -->
      <div
        v-for="r in RANGES"
        :key="r.value"
        v-focusable="{ id: `rank-${r.value}` }"
        class="tv-chip"
        :class="[{ 'is-active': range === r.value }]"
        @click="switchRange(r.value)"
      >
        <span>{{ t(r.label) }}</span>
      </div>

      <div class="tv-toolbar__spacer" />

      <!-- VS 对比：从列表行进入（同曲历史成绩） -->
      <div v-focusable="{ id: 'rank-back' }" class="tv-chip" @click="router.back()">
        <t-icon name="chevron-left" />
        <span>{{ t('common.back') }}</span>
      </div>
    </div>

    <!-- VS 对比浮层：同曲全部历史成绩按分数降序，前三名高亮 -->
    <div v-if="vsSong" class="tv-overlay">
      <div class="tv-overlay__panel tv-import-panel">
        <div class="tv-subtitle">{{ t('pages.ktv.rankVs') }} · {{ vsSong.songTitle || vsSong.songHash }}</div>
        <div class="tv-import-list">
          <div v-for="(item, idx) in vsList" :key="item.id" class="tv-source-item" :class="[{ 'is-vs-top': idx < 3 }]">
            <span class="tv-vs-rank">{{ idx + 1 }}</span>
            <span>{{ item.singer || `${t('pages.ktv.rankSinger')} ?` }}</span>
            <span class="tv-vs-score">{{ Math.round(item.score) }}</span>
          </div>
          <div v-if="!vsList.length" class="tv-empty">{{ t('common.empty') }}</div>
        </div>
        <div class="tv-dir-actions">
          <div v-focusable="{ id: 'vs-close' }" class="tv-chip is-primary" @click="closeVs">
            <t-icon name="close" />
            <span>{{ t('common.close') }}</span>
          </div>
        </div>
      </div>
    </div>

    <div v-if="loading" class="tv-empty">{{ t('common.loading') }}</div>
    <div v-else-if="!list.length" class="tv-empty">{{ t('pages.ktv.rankEmpty') }}</div>

    <!-- 排行榜列表：名次 / 歌曲 / 演唱者 / 得分 -->
    <div v-else class="tv-rank-list">
      <div
        v-for="(item, idx) in list"
        :key="item.id"
        v-focusable="{ id: `rank-item-${idx}` }"
        class="tv-rank-item"
        @click="openVs(item)"
      >
        <span class="tv-rank-item__pos" :class="[`is-top-${Math.min(idx + 1, 3)}`]">{{ idx + 1 }}</span>
        <div class="tv-rank-item__main">
          <div class="tv-rank-item__title">{{ item.songTitle || item.songHash }}</div>
          <div class="tv-rank-item__singer">
            {{ t('pages.ktv.rankSinger') }}: {{ item.singer || '?' }}
            <em v-if="item.mode === 'duet'" class="tv-rank-item__mode">{{ t('pages.ktv.rankVs') }}</em>
          </div>
        </div>
        <span class="tv-rank-item__score">{{ Math.round(item.score) }}</span>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchKtvScoreBySong, fetchKtvScoreRank } from '@/api/moment';
import { focusTo } from '@/tv/keymap';

interface ScoreRecord {
  id: string;
  songHash: string;
  songTitle: string;
  singer: string;
  score: number;
  mode: 'solo' | 'duet';
  createdAt: number;
}

/**
 * KTV 排行榜（TV 大屏）：今日/本周/总榜切换，行焦点 OK 弹同曲 VS 对比浮层。
 */
const router = useRouter();
const { t } = useI18n();

const RANGES = [
  { value: 'today', label: 'pages.ktv.rankToday' },
  { value: 'week', label: 'pages.ktv.rankWeek' },
  { value: 'all', label: 'pages.ktv.rankAll' },
] as const;

const range = ref<'today' | 'week' | 'all'>('today');
const list = ref<ScoreRecord[]>([]);
const loading = ref(true);

const load = async (): Promise<void> => {
  loading.value = true;
  try {
    const resp = await fetchKtvScoreRank({ range: range.value, limit: 50 });
    list.value = resp?.data ?? [];
  } catch {
    list.value = [];
  } finally {
    loading.value = false;
    requestAnimationFrame(() => focusTo('rank-item-0'));
  }
};

const switchRange = (value: 'today' | 'week' | 'all'): void => {
  if (range.value === value) return;
  range.value = value;
  void load();
};

/* VS 对比浮层 */
const vsSong = ref<ScoreRecord | null>(null);
const vsList = ref<ScoreRecord[]>([]);

const openVs = async (item: ScoreRecord): Promise<void> => {
  vsSong.value = item;
  vsList.value = [];
  try {
    const resp = await fetchKtvScoreBySong(item.songHash);
    vsList.value = resp?.data ?? [];
  } catch {
    vsList.value = [];
  }
};

const closeVs = (): void => {
  vsSong.value = null;
  requestAnimationFrame(() => focusTo('rank-item-0'));
};

onMounted(() => void load());
onBeforeUnmount(() => {
  vsSong.value = null;
});
</script>
