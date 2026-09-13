<template>
  <div v-if="tvVolumeOsdVisible" class="tv-volume-osd">
    <t-icon :name="volumeIcon" class="tv-volume-osd__icon" />
    <div class="tv-volume-osd__bar">
      <div class="tv-volume-osd__fill" :style="{ width: `${percent}%` }" />
    </div>
    <span class="tv-volume-osd__num">{{ percent }}%</span>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue';

import { tvVolumeOsdValue, tvVolumeOsdVisible } from '@/tv/volume';

/** 展示值可能来自 mpv 音量（可 >1），按 100% 封顶 */
const percent = computed(() => Math.min(100, Math.round(tvVolumeOsdValue.value * 100)));

const volumeIcon = computed(() => {
  if (tvVolumeOsdValue.value <= 0) return 'sound-mute';
  if (tvVolumeOsdValue.value < 0.5) return 'sound-down';
  return 'sound-up';
});
</script>
