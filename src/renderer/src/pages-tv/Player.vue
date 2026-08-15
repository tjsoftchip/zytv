<template>
  <div class="tv-player">
    <div class="tv-player__video">
      <multi-player ref="playerRef" @update-time="onTimeUpdate" />
    </div>

    <div v-if="osdMsg" class="tv-osd">{{ osdMsg }}</div>

    <div class="tv-player__topbar" :class="[{ 'is-show': controlsVisible }]">
      <div class="tv-player__title">{{ title }}</div>
      <div v-focusable="{ id: 'btn-exit' }" class="tv-page-btn" @click="goBack">
        <t-icon name="chevron-left" />
        <span>{{ t('common.back') }}</span>
      </div>
    </div>

    <div class="tv-player__controlbar" :class="[{ 'is-show': controlsVisible }]">
      <div class="tv-player__progress">
        <div class="tv-player__time">{{ formatTime(currentTime) }} / {{ formatTime(duration) }}</div>
        <div class="tv-player__progress-track">
          <div class="tv-player__progress-fill" :style="{ width: `${progressPercent}%` }" />
        </div>
        <div class="tv-player__time">{{ t('common.volume') }} {{ Math.round(volume * 100) }}% · {{ rateLabel }}</div>
      </div>

      <div class="tv-player__buttons">
        <div v-focusable="{ id: 'ctrl-play' }" class="tv-ctrl is-primary" @click="togglePlay">
          <t-icon :name="isPlaying ? 'pause' : 'play'" />
          <span>{{ isPlaying ? t('common.pause') : t('common.play') }}</span>
        </div>

        <template v-if="isFilm">
          <div v-focusable="{ id: 'ctrl-prev' }" class="tv-ctrl" @click="prevEpisode">
            <t-icon name="previous" />
            <span>{{ t('common.prevEpisode') }}</span>
          </div>
          <div v-focusable="{ id: 'ctrl-next' }" class="tv-ctrl" @click="nextEpisode">
            <t-icon name="next" />
            <span>{{ t('common.nextEpisode') }}</span>
          </div>
        </template>

        <div v-focusable="{ id: 'ctrl-back10' }" class="tv-ctrl" @click="seekBy(-10)">
          <t-icon name="chevron-left-double" />
          <span>-10s</span>
        </div>
        <div v-focusable="{ id: 'ctrl-fwd10' }" class="tv-ctrl" @click="seekBy(10)">
          <t-icon name="chevron-right-double" />
          <span>+10s</span>
        </div>

        <div v-if="isFilm" v-focusable="{ id: 'ctrl-rate' }" class="tv-ctrl" @click="cycleRate">
          <t-icon name="time" />
          <span>{{ rateLabel }}</span>
        </div>

        <div v-focusable="{ id: 'ctrl-volume-up' }" class="tv-ctrl" @click="changeVolume(0.05)">
          <t-icon name="sound" />
          <span>{{ t('common.volume') }}+</span>
        </div>
        <div v-focusable="{ id: 'ctrl-volume-down' }" class="tv-ctrl" @click="changeVolume(-0.05)">
          <t-icon name="sound-down" />
          <span>{{ t('common.volume') }}-</span>
        </div>
        <div v-focusable="{ id: 'ctrl-volume-mute' }" class="tv-ctrl" @click="toggleMute">
          <t-icon :name="isMuted ? 'sound-mute' : 'sound'" />
          <span>{{ isMuted ? t('common.muted') : `${Math.round(volume * 100)}%` }}</span>
        </div>

        <div v-focusable="{ id: 'ctrl-skip-start' }" class="tv-ctrl" @click="skipHead">
          <t-icon name="forward" />
          <span>{{ t('common.skipHead') }}</span>
        </div>
        <div v-focusable="{ id: 'ctrl-skip-end' }" class="tv-ctrl" @click="skipTail">
          <t-icon name="forward" />
          <span>{{ t('common.skipTail') }}</span>
        </div>

        <div v-if="isFilm" v-focusable="{ id: 'ctrl-decode' }" class="tv-ctrl" @click="cycleDecode">
          <t-icon name="setting" />
          <span>{{ decodeLabel }}</span>
        </div>

        <div v-if="flagList.length > 1" v-focusable="{ id: 'ctrl-source' }" class="tv-ctrl" @click="cycleSource">
          <t-icon name="swap" />
          <span>{{ t('common.source') }}:{{ currentFlag }}</span>
        </div>

        <div
          v-if="isLive && episodes.length > 1"
          v-focusable="{ id: 'ctrl-line' }"
          class="tv-ctrl"
          @click="switchLine(1)"
        >
          <t-icon name="swap" />
          <span>{{ t('common.line') }} {{ episodeIndex + 1 }}/{{ episodes.length }}</span>
        </div>

        <div v-if="isFilm" v-focusable="{ id: 'ctrl-episodes' }" class="tv-ctrl" @click="showEpisodePanel">
          <t-icon name="view-list" />
          <span>{{ t('common.episodes') }}</span>
        </div>
      </div>
    </div>

    <div class="tv-episode-panel" :class="[{ 'is-show': showEpisode }]">
      <div class="tv-episode-panel__flagbar">
        <div
          v-for="(flag, fIdx) in flagList"
          :key="flag"
          v-focusable="{ id: `pflag-${fIdx}` }"
          class="tv-episode-panel__flag"
          :class="[{ 'is-current': flag === currentFlag }]"
          @click="switchFlag(flag)"
        >
          {{ flag }}
        </div>
      </div>
      <div class="tv-episode-panel__scroll">
        <div class="tv-episodes">
          <div
            v-for="(ep, eIdx) in episodes"
            :key="`${ep.text}${eIdx}`"
            v-focusable="{ id: `pep-${eIdx}` }"
            class="tv-ep"
            :class="[{ 'is-current': eIdx === episodeIndex }]"
            @click="playIndex(eIdx)"
          >
            {{ ep.text }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { getSettingDetail } from '@/api/setting';
import type { IMultiPlayerOptions, MultiPlayerInstance } from '@/components/multi-player';
import { MultiPlayer } from '@/components/multi-player';
import { getTvStore } from '@/store';
import type { TvKeyEvent } from '@/tv/keymap';
import { defaultTvKeyHandler, focusTo, setTvKeyHandler } from '@/tv/keymap';
import type { PlaySession, PlaySessionEpisode } from '@/tv/play';
import { parsePlayQuery, resolvePlayUrl } from '@/tv/play';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const tvStore = getTvStore();

const playerRef = useTemplateRef<MultiPlayerInstance | null>('playerRef');

/** 播放器实例暴露的是方法式 API，而类型为 IMultiPlayerAdapter（属性式），统一走运行时访问 */
const player = (): any => playerRef.value;

const session = ref<PlaySession | null>(null);
const title = ref('');
const episodesByFlag = ref<Record<string, PlaySessionEpisode[]>>({});
const flagList = ref<string[]>([]);
const currentFlag = ref('');
const episodeIndex = ref(0);
const reverse = ref(false);

const episodes = computed(() => {
  const list = episodesByFlag.value[currentFlag.value] ?? [];
  return reverse.value ? [...list].reverse() : list;
});

const isPlaying = ref(false);
const isMuted = ref(false);
const volume = ref(0.8);
const playbackRate = ref(1);
const currentTime = ref(0);
const duration = ref(0);
const controlsVisible = ref(false);
const showEpisode = ref(false);
const osdMsg = ref('');
const decodeSoft = ref(false);
/** 正在切换线路，避免 video:error 递归触发 */
const switchingLine = ref(false);
/** 播放器内核类型（设置中可选择西瓜/艺术），custom 外部播放器在 TV 模式下回退 artplayer */
const playerType = ref<'artplayer' | 'xgplayer'>('artplayer');

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
let rateIndex = 2;

let hideTimer: number | undefined;
let osdTimer: number | undefined;

const isFilm = computed(() => session.value?.type === 'film');
const isLive = computed(() => session.value?.type === 'live');
const progressPercent = computed(() => {
  if (!duration.value) return 0;
  return Math.min(100, Math.max(0, (currentTime.value / duration.value) * 100));
});
const rateLabel = computed(() => `x${playbackRate.value}`);
const decodeLabel = computed(() => (decodeSoft.value ? t('common.decodeSoft') : t('common.decodeAuto')));

const formatTime = (sec: number): string => {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const s = Math.floor(sec % 60);
  const m = Math.floor((sec / 60) % 60);
  const h = Math.floor(sec / 3600);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};

const showOsd = (msg: string, duration = 1000): void => {
  osdMsg.value = msg;
  if (osdTimer) window.clearTimeout(osdTimer);
  osdTimer = window.setTimeout(() => {
    osdMsg.value = '';
  }, duration);
};

const showControls = (): void => {
  controlsVisible.value = true;
  resetHideTimer();
  // 进入控制栏导航态，自动把焦点定位到播放按钮
  requestAnimationFrame(() => focusTo('ctrl-play'));
};

const resetHideTimer = (): void => {
  if (hideTimer) window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    if (!showEpisode.value && isPlaying.value) {
      controlsVisible.value = false;
      (document.activeElement as HTMLElement | null)?.blur?.();
    }
  }, 6000);
};

const onTimeUpdate = ({ currentTime: cur, duration: dur }: { currentTime: number; duration: number }): void => {
  currentTime.value = Number.isFinite(cur) ? cur : 0;
  duration.value = Number.isFinite(dur) ? dur : 0;
};

const attachInstanceEvents = (): void => {
  const ins = player()?.instance?.() as any;
  if (!ins) return;
  ins.on?.('video:playing', () => {
    isPlaying.value = true;
    clearLineTimeout();
    resetHideTimer();
    // 延迟检测视频轨是否成功解码：
    // HEVC (H.265) 编码的直播流在 Chromium MSE 下视频轨无法解码，
    // 音频轨正常 → 表现为"只有声音没有图像"且不触发 video:error，
    // 需要主动检查 videoWidth 并在多线路时自动切换。
    scheduleNoVideoCheck();
  });
  ins.on?.('video:pause', () => {
    isPlaying.value = false;
  });
  ins.on?.('video:ended', () => {
    isPlaying.value = false;
    if (isFilm.value && episodeIndex.value < episodes.value.length - 1) {
      showOsd(t('common.autoNext'), 1500);
      playIndex(episodeIndex.value + 1);
    }
  });
  // 播放失败：自动切换到下一条线路（直播聚合多线路场景）
  ins.on?.('video:error', () => {
    if (switchingLine.value) return;
    clearLineTimeout();
    const total = episodes.value.length;
    if (total <= 1) return;
    const next = episodeIndex.value + 1;
    if (next < total) {
      switchingLine.value = true;
      showOsd(`${t('common.lineFailed')} → ${next + 1}/${total}`, 1500);
      playIndex(next);
    } else {
      showOsd(t('common.allLinesFailed'), 2000);
    }
  });
};

/** 单条线路加载超时时间（ms）：超过仍未开始播放则视为线路失效 */
const LINE_LOAD_TIMEOUT = 12000;
let lineTimeoutTimer: number | undefined;

const startLineTimeout = (): void => {
  clearLineTimeout();
  if (!isLive.value || episodes.value.length <= 1) return;
  lineTimeoutTimer = window.setTimeout(() => {
    if (switchingLine.value) return;
    const total = episodes.value.length;
    const next = episodeIndex.value + 1;
    if (next < total) {
      switchingLine.value = true;
      showOsd(`${t('common.lineTimeout')} → ${next + 1}/${total}`, 1500);
      playIndex(next);
    } else {
      showOsd(t('common.allLinesFailed'), 2000);
    }
  }, LINE_LOAD_TIMEOUT);
};

const clearLineTimeout = (): void => {
  if (lineTimeoutTimer !== undefined) {
    window.clearTimeout(lineTimeoutTimer);
    lineTimeoutTimer = undefined;
  }
};

/** 有声音无图像检测延迟（ms）：开始播放后等视频轨解码就绪 */
const NO_VIDEO_CHECK_DELAY = 2500;
let noVideoCheckTimer: number | undefined;

const scheduleNoVideoCheck = (): void => {
  clearNoVideoCheck();
  // 仅直播聚合多线路场景需要自动切换
  if (!isLive.value || episodes.value.length <= 1) return;
  noVideoCheckTimer = window.setTimeout(() => {
    if (switchingLine.value) return;
    const ins = player()?.instance?.() as any;
    const video = ins?.video as HTMLVideoElement | undefined;
    const width = video?.videoWidth ?? 0;
    // videoWidth 为 0 说明视频轨没有解码成功（HEVC 等不支持编码），只有音频在播
    if (width > 0) return;
    const total = episodes.value.length;
    const next = episodeIndex.value + 1;
    if (next < total) {
      switchingLine.value = true;
      showOsd(`${t('common.lineNoVideo')} → ${next + 1}/${total}`, 1500);
      playIndex(next);
    } else {
      showOsd(t('common.allLinesFailed'), 2000);
    }
  }, NO_VIDEO_CHECK_DELAY);
};

const clearNoVideoCheck = (): void => {
  if (noVideoCheckTimer !== undefined) {
    window.clearTimeout(noVideoCheckTimer);
    noVideoCheckTimer = undefined;
  }
};

/** 手动切换线路：delta=1 下一条，delta=-1 上一条（循环） */
const switchLine = (delta: 1 | -1 = 1): void => {
  const total = episodes.value.length;
  if (total <= 1) return;
  const next = (((episodeIndex.value + delta) % total) + total) % total;
  switchingLine.value = true;
  showOsd(`${t('common.line')} ${next + 1}/${total}`, 1200);
  playIndex(next);
};

const loadEpisode = async (index: number): Promise<void> => {
  const s = session.value;
  if (!s) return;
  const ep = episodes.value[index];
  if (!ep) return;

  const resolved = await resolvePlayUrl(s.uuid, currentFlag.value, ep.link);
  if (!resolved.url) {
    showOsd(t('pages.player.message.noPlayUrl'));
    return;
  }

  episodeIndex.value = index;
  tvStore.markPlayed(s.vodId ?? '', `${ep.text}$${ep.link}`);
  switchingLine.value = false;
  clearNoVideoCheck();

  const options: Partial<IMultiPlayerOptions> = {
    container: 'tv-player-mse',
    url: resolved.url,
    type: decodeSoft.value ? 'hls' : 'auto',
    isLive: isLive.value,
    next: false,
    autoplay: true,
    startTime: 0,
    headers: resolved.headers,
  };
  await player()?.create(options, playerType.value);
  attachInstanceEvents();
  startLineTimeout();

  if (!isLive.value) {
    player()?.setPlaybackRate(playbackRate.value);
  }
};

const togglePlay = (): void => {
  player()?.togglePlay();
};

const seekBy = (delta: number): void => {
  const next = Math.max(0, Math.min(duration.value || 0, currentTime.value + delta));
  player()?.seek(next);
  showOsd(`${delta > 0 ? '+' : ''}${delta}s  ${formatTime(next)}`);
};

const changeVolume = (delta: number): void => {
  const next = Math.max(0, Math.min(1, (player()?.volume?.() ?? volume.value) + delta));
  volume.value = next;
  player()?.setVolume(next);
  if (next > 0 && isMuted.value) {
    isMuted.value = false;
    player()?.setMuted(false);
  }
  showOsd(`${t('common.volume')} ${Math.round(next * 100)}%`);
};

const toggleMute = (): void => {
  isMuted.value = !isMuted.value;
  player()?.setMuted(isMuted.value);
  showOsd(isMuted.value ? t('common.muted') : `${t('common.volume')} ${Math.round(volume.value * 100)}%`);
};

const cycleRate = (): void => {
  rateIndex = (rateIndex + 1) % RATES.length;
  playbackRate.value = RATES[rateIndex];
  player()?.setPlaybackRate(playbackRate.value);
  showOsd(`倍速 x${playbackRate.value}`);
};

const cycleDecode = (): void => {
  decodeSoft.value = !decodeSoft.value;
  const index = episodeIndex.value;
  showOsd(decodeSoft.value ? t('common.decodeSoft') : t('common.decodeAuto'));
  loadEpisode(index);
};

const cycleSource = (): void => {
  if (!flagList.value.length) return;
  const idx = flagList.value.indexOf(currentFlag.value);
  switchFlag(flagList.value[(idx + 1) % flagList.value.length]);
};

const switchFlag = (flag: string): void => {
  if (flag === currentFlag.value) return;
  // 换算：当前显示序号 → 原序 → 新线路下的显示序号
  const oldLen = (episodesByFlag.value[currentFlag.value] ?? []).length;
  const oldOriginal = reverse.value ? oldLen - 1 - episodeIndex.value : episodeIndex.value;
  const newList = episodesByFlag.value[flag] ?? [];
  const newLen = newList.length;
  const clamped = Math.min(Math.max(oldOriginal, 0), Math.max(newLen - 1, 0));
  const newDisplay = reverse.value ? newLen - 1 - clamped : clamped;
  currentFlag.value = flag;
  showOsd(`换源：${flag}`, 1200);
  loadEpisode(newDisplay);
};

const prevEpisode = (): void => {
  if (episodeIndex.value > 0) playIndex(episodeIndex.value - 1);
  else showOsd(t('common.firstEpisode'));
};

const nextEpisode = (): void => {
  if (episodeIndex.value < episodes.value.length - 1) playIndex(episodeIndex.value + 1);
  else showOsd(t('common.lastEpisode'));
};

const playIndex = (index: number): void => {
  showEpisode.value = false;
  showControls();
  loadEpisode(index);
};

const showEpisodePanel = (): void => {
  showEpisode.value = true;
  if (hideTimer) window.clearTimeout(hideTimer);
  requestAnimationFrame(() => focusTo('pep-0'));
};

const skipHead = (): void => {
  const target = Math.min(90, Math.max(0, (duration.value || 0) - 10));
  player()?.seek(target);
  showOsd(`跳过片头 → ${formatTime(target)}`);
};

const skipTail = (): void => {
  const target = Math.max(0, (duration.value || 0) - 60);
  player()?.seek(target);
  showOsd(`跳过片尾 → ${formatTime(target)}`);
};

const goBack = (): void => {
  router.back();
};

/**
 * 长按快进/快退的连续触发调度。
 *
 * 按住方向键时，浏览器会以 ~500ms 的 keydown 重复间隔（repeat=true）持续派发事件。
 * 这里用显式定时器实现"间隔递减"的连续 seek：首次立即触发，随后 380ms 开始重复，
 * 每次重复后把间隔乘以 0.8（下限 90ms），模拟 TVBox 长按越按越快的体感。
 */
/** 点按跳转秒数 */
const SEEK_STEP = 10;
/** 长按判定阈值（ms）：按下超过该时长视为长按滑动 */
const LONG_PRESS_DELAY = 400;
/** 长按滑动：每个 tick 累积的秒数（模拟滑动播放条） */
const SEEK_SLIDE_STEP = 5;
/** 长按滑动 tick 间隔（ms） */
const SEEK_SLIDE_INTERVAL = 120;

/** 当前长按方向：1 快进 / -1 快退 / 0 无 */
let seekDirection: 1 | -1 | 0 = 0;
/** 长按预览目标时间（秒） */
let seekPreviewTarget = 0;
/** 长按判定定时器 */
let longPressTimer: number | undefined;
/** 长按滑动 tick 定时器 */
let slideTimer: number | undefined;

const clampTime = (t: number): number => Math.max(0, Math.min(duration.value || 0, t));

/**
 * 按下方向键：
 * - 点按（400ms 内松开）：立即跳 10s
 * - 长按：进入滑动预览模式，期间只更新 OSD 目标时间、不实际 seek，
 *   直到松开按键才真正 seek 到最终位置（避免长按期间反复跳转卡顿、白传流量）
 */
const startSeekPreview = (delta: 1 | -1): void => {
  // keydown 会随按住持续重复触发，已在预览中则忽略
  if (seekDirection !== 0) return;
  seekDirection = delta;
  seekPreviewTarget = clampTime(currentTime.value + delta * SEEK_STEP);

  longPressTimer = window.setTimeout(() => {
    longPressTimer = undefined;
    // 进入长按滑动预览：只更新目标时间 OSD，不 seek
    slideTimer = window.setInterval(() => {
      seekPreviewTarget = clampTime(seekPreviewTarget + delta * SEEK_SLIDE_STEP);
      showOsd(`${delta > 0 ? '⏩' : '⏪'} ${formatTime(seekPreviewTarget)}`, 800);
    }, SEEK_SLIDE_INTERVAL);
  }, LONG_PRESS_DELAY);
};

/** 松开方向键：点按立即跳 10s；长按 seek 到最终目标并停止预览 */
const endSeekPreview = (): void => {
  if (seekDirection === 0) return;
  const delta = seekDirection;

  if (longPressTimer !== undefined) {
    // 点按：400ms 内松开，立即跳 10s
    window.clearTimeout(longPressTimer);
    longPressTimer = undefined;
    seekBy(delta * SEEK_STEP);
  } else if (slideTimer !== undefined) {
    // 长按：松开时 seek 到最终目标位置
    window.clearInterval(slideTimer);
    slideTimer = undefined;
    const target = clampTime(seekPreviewTarget);
    player()?.seek(target);
    showOsd(`${delta > 0 ? '⏩' : '⏪'} ${formatTime(target)}`, 1000);
  }

  seekDirection = 0;
};

const stopSeekLoop = (): void => {
  if (longPressTimer !== undefined) {
    window.clearTimeout(longPressTimer);
    longPressTimer = undefined;
  }
  if (slideTimer !== undefined) {
    window.clearInterval(slideTimer);
    slideTimer = undefined;
  }
  seekDirection = 0;
};

/** keyup 兜底：松开左右方向键时结束长按预览（点按立即跳 10s / 长按 seek 到最终位置） */
const onSeekKeyUp = (event: KeyboardEvent): void => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  endSeekPreview();
};

/**
 * 三态状态机驱动遥控按键，显式状态切换不依赖 document.activeElement：
 *
 * - playing（播放态）：controlsVisible=false, showEpisode=false
 *     上/下 → 音量增减；左/右 → 快退/快进 10s（长按连续加速）；确认 → 暂停/播放；
 *     menu → 进入控制栏导航态（所有类型统一）；back → 退出。
 *
 * - controls（控制栏导航态）：controlsVisible=true, showEpisode=false
 *     进入时自动 focusTo('ctrl-play')；方向键 → 移动焦点；确认 → 激活按钮；
 *     menu → 回到播放态；back → 回到播放态。空闲 6s 自动隐藏回 playing。
 *
 * - episodes（选集面板态）：showEpisode=true
 *     进入时自动 focusTo('pep-0')；方向键 → 移动焦点；确认 → 播放选中集；
 *     menu/back → 关闭面板回 controls 态。
 */
const handleTvKey = (event: TvKeyEvent, raw: KeyboardEvent): void => {
  // 选集面板态
  if (showEpisode.value) {
    switch (event) {
      case 'move-up':
      case 'move-down':
      case 'move-left':
      case 'move-right':
        defaultTvKeyHandler(event, raw);
        return;
      case 'confirm':
        defaultTvKeyHandler(event, raw);
        return;
      case 'back':
      case 'menu':
        showEpisode.value = false;
        showControls();
        raw.preventDefault();
        return;
    }
  }

  // 控制栏导航态
  if (controlsVisible.value) {
    switch (event) {
      case 'move-up':
      case 'move-down':
      case 'move-left':
      case 'move-right':
        defaultTvKeyHandler(event, raw);
        resetHideTimer();
        return;
      case 'confirm':
        defaultTvKeyHandler(event, raw);
        resetHideTimer();
        return;
      case 'back':
      case 'menu':
        controlsVisible.value = false;
        (document.activeElement as HTMLElement | null)?.blur?.();
        raw.preventDefault();
        return;
    }
  }

  // 播放态
  switch (event) {
    case 'move-up':
      changeVolume(0.05);
      raw.preventDefault();
      break;
    case 'move-down':
      changeVolume(-0.05);
      raw.preventDefault();
      break;
    case 'move-left':
      // 直播不支持快进/倍速：左右键切换同一频道的不同通道
      if (isLive.value) switchLine(-1);
      else startSeekPreview(-1);
      raw.preventDefault();
      break;
    case 'move-right':
      if (isLive.value) switchLine(1);
      else startSeekPreview(1);
      raw.preventDefault();
      break;
    case 'confirm':
      togglePlay();
      raw.preventDefault();
      break;
    case 'menu':
      showControls();
      raw.preventDefault();
      break;
    case 'back':
      goBack();
      raw.preventDefault();
      break;
  }
};

/**
 * keyup 兜底：松开方向键时停止长按 seek 循环。
 * keymap 的 keydownListener 只拦截 keydown，keyup 会原样冒泡到这里——
 * 不过我们其实需要的是全局 keyup，在 onMounted 里单独挂监听更可靠。
 */

let restoreHandler: (() => void) | null = null;

onMounted(async () => {
  const raw = (route.query.data as string) || '';
  let s = parsePlayQuery(raw);
  if (!s) {
    // 兼容旧调用：?url=xxx&type=xxx
    const url = decodeURIComponent((route.query.url as string) || '');
    const type = (route.query.type as string) || '';
    if (!url) {
      router.replace('/tv');
      return;
    }
    s = {
      uuid: '',
      flag: '',
      flagList: [],
      episodesByFlag: { '': [{ text: '正片', link: url }] },
      index: 0,
      name: '',
      type: (type === 'live' ? 'live' : 'parse') as 'live' | 'parse',
      reverse: false,
    };
  }

  session.value = s;
  episodesByFlag.value = s.episodesByFlag;
  flagList.value = s.flagList?.length ? s.flagList : [s.flag];
  currentFlag.value = s.flag || flagList.value[0] || '';
  episodeIndex.value = s.index ?? 0;
  reverse.value = !!s.reverse;
  title.value = s.name;
  restoreHandler = setTvKeyHandler(handleTvKey);

  // 读取播放器内核设置（西瓜/艺术），custom 回退 artplayer
  try {
    const playerResp = await getSettingDetail('player');
    const type = playerResp?.data?.type ?? playerResp?.type;
    if (type === 'xgplayer' || type === 'artplayer') playerType.value = type;
  } catch {
    // 读取失败用默认 artplayer
  }

  await loadEpisode(episodeIndex.value);
  showControls();
  requestAnimationFrame(() => {
    focusTo('ctrl-play');
  });
  // 松开左右方向键 → 结束长按 seek 预览（点按立即跳 / 长按 seek 到最终位置）
  window.addEventListener('keyup', onSeekKeyUp);
});

onBeforeUnmount(() => {
  restoreHandler?.();
  window.removeEventListener('keyup', onSeekKeyUp);
  stopSeekLoop();
  clearLineTimeout();
  clearNoVideoCheck();
  if (hideTimer) window.clearTimeout(hideTimer);
  if (osdTimer) window.clearTimeout(osdTimer);
  player()?.destroy();
});
</script>
