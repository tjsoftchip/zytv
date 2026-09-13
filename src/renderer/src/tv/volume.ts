/**
 * TV 全局音量状态与音量 OSD 控制。
 *
 * 遥控音量键（手机遥控 WS / CEC / 键盘）经 keymap 分发到 adjustTvVolume：
 * - 全页面生效（不依赖播放页），音量值跨页面共享并本地持久化；
 * - 同时弹出全局音量条 OSD（TvVolumeOsd.vue，挂在 App 根部）。
 *
 * 播放页（Player.vue）直接复用 tvVolume 作为其音量源，避免双份音量状态。
 */

import { ref } from 'vue';

const STORAGE_KEY = 'zyfun.tv.volume';
const DEFAULT_VOLUME = 0.8;
const OSD_DURATION = 1200;

function loadVolume(): number {
  try {
    const v = Number(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(v) && v >= 0 && v <= 1) return v;
  } catch {
    /* 存储不可用时回退默认值 */
  }
  return DEFAULT_VOLUME;
}

/** 全局 TV 音量（0-1） */
export const tvVolume = ref(loadVolume());

/** 音量 OSD：当前展示值（0-1）与可见性 */
export const tvVolumeOsdValue = ref(0);
export const tvVolumeOsdVisible = ref(false);

let osdTimer: number | undefined;

/** 弹出音量 OSD（自动隐藏）。value 缺省沿用当前全局音量 */
export function showTvVolumeOsd(value?: number, duration = OSD_DURATION): void {
  tvVolumeOsdValue.value = typeof value === 'number' ? value : tvVolume.value;
  tvVolumeOsdVisible.value = true;
  if (osdTimer) window.clearTimeout(osdTimer);
  osdTimer = window.setTimeout(() => {
    tvVolumeOsdVisible.value = false;
  }, duration);
}

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(tvVolume.value));
  } catch {
    /* 存储不可用时忽略 */
  }
}

/** 遥控音量键：增减全局音量并弹出 OSD，返回新音量 */
export function adjustTvVolume(delta: number): number {
  tvVolume.value = Math.max(0, Math.min(1, tvVolume.value + delta));
  persist();
  showTvVolumeOsd(tvVolume.value);
  return tvVolume.value;
}

/** 设定全局音量（如播放内核回读真实音量时同步），不弹 OSD */
export function setTvVolume(volume: number): void {
  if (!Number.isFinite(volume)) return;
  tvVolume.value = Math.max(0, Math.min(1, volume));
  persist();
}
