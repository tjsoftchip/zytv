<template>
  <div v-if="tvScoreOsdVisible" class="tv-score-osd" :class="[{ 'is-final': isFinal, 'is-record': tvScoreRecord }]">
    <t-icon name="chart-bar" class="tv-score-osd__icon" />
    <div class="tv-score-osd__main">
      <div class="tv-score-osd__bar">
        <div class="tv-score-osd__fill" :style="{ width: `${tvScoreLive}%` }" />
      </div>
      <div class="tv-score-osd__meta">
        <span class="tv-score-osd__num">{{ displayScore }}</span>
        <span v-if="isFinal && tvScoreRecord" class="tv-score-osd__tag">{{ t('pages.ktv.scoreRecord') }}</span>
        <span v-else-if="isFinal && tvScoreBest >= 0" class="tv-score-osd__tag">
          {{ t('pages.ktv.scoreBestGap', [Math.max(0, Math.round(tvScoreBest - tvScoreFinal))]) }}
        </span>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { tvScoreBest, tvScoreFinal, tvScoreLive, tvScoreOsdPhase, tvScoreOsdVisible, tvScoreRecord } from '@/tv/score';

/**
 * KTV 评分 OSD（App 根部挂载，与 TvVolumeOsd 同模式）：
 * live=演唱中实时分（进度条推进，不自动隐藏）；final=结束总分定格 + 破纪录/距最佳对比。
 */
const { t } = useI18n();

const isFinal = computed(() => tvScoreOsdPhase.value === 'final');
const displayScore = computed(() => Math.round(tvScoreLive.value));
</script>
