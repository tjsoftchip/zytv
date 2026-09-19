/**
 * KTV 评分 OSD 全局状态（复用 TvVolumeOsd 的 App 根部挂载模式）：
 * - 演唱中：实时分（playScore 节流刷新，进度条 + 数值）
 * - 演唱结束：总分定格 + 与该曲历史最佳的对比文案（破纪录/距最佳）
 *
 * 数据源：KTV 播放页的分析产物实时回调（每帧 pitch → 0-100 分）；
 * 无实时数据源的演唱（如外部播放）仅用 showTvScoreOsd(total) 展示总分。
 */

import { ref } from 'vue';

const OSD_DURATION = 4000;

/** OSD 可见性 */
export const tvScoreOsdVisible = ref(false);
/** 展示阶段：live=演唱中实时分 | final=结束总分 */
export const tvScoreOsdPhase = ref<'live' | 'final'>('live');
/** 当前实时分（0-100），演唱中节流更新 */
export const tvScoreLive = ref(0);
/** 结束总分（0-100） */
export const tvScoreFinal = ref(0);
/** 该曲历史最佳分（-1 = 无历史），结束态对比用 */
export const tvScoreBest = ref(-1);
/** 是否刷新历史最佳（破纪录） */
export const tvScoreRecord = ref(false);

let osdTimer: number | undefined;

const clearTimer = (): void => {
  if (osdTimer) window.clearTimeout(osdTimer);
  osdTimer = undefined;
};

/** 演唱中：更新实时分（OSD 不自动隐藏，由结束/退出时收） */
export function updateTvScoreLive(score: number): void {
  if (!Number.isFinite(score)) return;
  tvScoreOsdPhase.value = 'live';
  tvScoreLive.value = Math.max(0, Math.min(100, score));
  tvScoreOsdVisible.value = true;
}

/** 演唱结束：定格总分 + 历史最佳对比，OSD 自动隐藏 */
export function showTvScoreOsd(score: number, best: number = -1, duration = OSD_DURATION): void {
  const final = Math.max(0, Math.min(100, score));
  tvScoreOsdPhase.value = 'final';
  tvScoreLive.value = final;
  tvScoreFinal.value = final;
  tvScoreBest.value = best;
  tvScoreRecord.value = best >= 0 && final > best;
  tvScoreOsdVisible.value = true;
  clearTimer();
  osdTimer = window.setTimeout(() => {
    tvScoreOsdVisible.value = false;
  }, duration);
}

/** 收起 OSD（切歌/退出演唱时调用） */
export function hideTvScoreOsd(): void {
  clearTimer();
  tvScoreOsdVisible.value = false;
}
