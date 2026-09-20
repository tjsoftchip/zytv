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
      </div>
      <!-- 最小化到小窗（仅内置播放器；mpv 会话隐藏） -->
      <div v-if="!mpvActive" v-focusable="{ id: 'btn-mini' }" class="tv-page-btn" @click="minimizeToMini">
        <t-icon name="picture-in-picture" />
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
        </div>

        <template v-if="isFilm">
          <div v-focusable="{ id: 'ctrl-prev' }" class="tv-ctrl" @click="prevEpisode">
            <t-icon name="previous" />
          </div>
          <div v-focusable="{ id: 'ctrl-next' }" class="tv-ctrl" @click="nextEpisode">
            <t-icon name="next" />
          </div>
        </template>

        <div v-focusable="{ id: 'ctrl-back10' }" class="tv-ctrl" @click="seekBy(-10)">
          <t-icon name="chevron-left-double" />
        </div>
        <div v-focusable="{ id: 'ctrl-fwd10' }" class="tv-ctrl" @click="seekBy(10)">
          <t-icon name="chevron-right-double" />
        </div>

        <div
          v-if="isFilm"
          v-focusable="{ id: 'ctrl-rate' }"
          class="tv-ctrl"
          :class="[{ 'is-active': playbackRate !== 1 }]"
          @click="cycleRate"
        >
          <t-icon name="time" />
        </div>

        <div v-focusable="{ id: 'ctrl-volume-up' }" class="tv-ctrl" @click="changeVolume(0.05)">
          <t-icon name="sound-up" />
        </div>
        <div v-focusable="{ id: 'ctrl-volume-down' }" class="tv-ctrl" @click="changeVolume(-0.05)">
          <t-icon name="sound-down" />
        </div>
        <div
          v-focusable="{ id: 'ctrl-volume-mute' }"
          class="tv-ctrl"
          :class="[{ 'is-active': isMuted }]"
          @click="toggleMute"
        >
          <t-icon :name="isMuted ? 'sound-mute' : 'sound'" />
        </div>

        <!-- 跳片头（场记板）/ 跳片尾（落幕）：记录点对整剧所有集生效，激活态高亮表示已记录 -->
        <div
          v-focusable="{ id: 'ctrl-skip-start' }"
          class="tv-ctrl"
          :class="[{ 'is-active': skipHeadTime > 0 }]"
          @click="skipHead"
        >
          <t-icon name="movie-clapper" />
        </div>
        <div
          v-focusable="{ id: 'ctrl-skip-end' }"
          class="tv-ctrl"
          :class="[{ 'is-active': skipTailTime > 0 }]"
          @click="skipTail"
        >
          <t-icon name="curtain" />
        </div>

        <div
          v-if="isFilm"
          v-focusable="{ id: 'ctrl-decode' }"
          class="tv-ctrl"
          :class="[{ 'is-active': decodeSoft }]"
          @click="cycleDecode"
        >
          <t-icon name="setting" />
        </div>

        <!-- 旁挂字幕开关（仅本地媒体库会话有旁挂字幕概念） -->
        <div
          v-if="isLocalFile"
          v-focusable="{ id: 'ctrl-subtitle' }"
          class="tv-ctrl"
          :class="[{ 'is-active': localSubtitleOn }]"
          @click="toggleLocalSubtitle"
        >
          <t-icon name="subtitle" />
        </div>

        <div v-if="flagList.length > 1" v-focusable="{ id: 'ctrl-source' }" class="tv-ctrl" @click="cycleSource">
          <t-icon name="swap" />
        </div>

        <div
          v-if="isLive && episodes.length > 1"
          v-focusable="{ id: 'ctrl-line' }"
          class="tv-ctrl"
          @click="switchLine(1)"
        >
          <t-icon name="swap" />
        </div>

        <div v-if="isFilm" v-focusable="{ id: 'ctrl-episodes' }" class="tv-ctrl" @click="showEpisodePanel">
          <t-icon name="view-list" />
        </div>

        <!-- DLNA 投屏（桌面壳内可用） -->
        <div
          v-if="isElectron"
          v-focusable="{ id: 'ctrl-cast' }"
          class="tv-ctrl"
          :class="[{ 'is-active': !!currentCastDevice }]"
          @click="openCastPanel"
        >
          <t-icon name="screencast" />
        </div>
      </div>
    </div>

    <!-- 投屏设备浮层 -->
    <div v-if="showCast" class="tv-overlay">
      <div class="tv-overlay__panel">
        <div class="tv-subtitle">{{ t('common.cast') }}</div>
        <div v-if="castSearching" class="tv-empty">{{ t('common.castSearching') }}</div>
        <div v-else-if="!castDevices.length" class="tv-empty">{{ t('common.castNoDevice') }}</div>
        <div v-else class="tv-source-panel">
          <div
            v-for="(device, i) in castDevices"
            :key="device.controlUrl"
            v-focusable="{ id: `cdev-${i}` }"
            class="tv-source-item"
            :class="[{ 'is-active': currentCastDevice?.controlUrl === device.controlUrl }]"
            @click="castTo(device)"
          >
            {{ device.name }}
          </div>
        </div>
        <div class="tv-cast-actions">
          <div v-focusable="{ id: 'btn-cast-refresh' }" class="tv-chip" @click="searchCastDevices">
            <t-icon name="refresh" />
            <span>{{ t('common.refresh') }}</span>
          </div>
          <div
            v-if="currentCastDevice"
            v-focusable="{ id: 'btn-cast-stop' }"
            class="tv-chip is-active"
            @click="stopCast"
          >
            <t-icon name="stop-circle" />
            <span>{{ t('common.castStop') }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 硬件解码失败 → 一键切软解重启确认浮层（VAAPI 不兼容隔行/特殊编码时兜底） -->
    <div v-if="showSoftDecode" class="tv-overlay">
      <div class="tv-overlay__panel tv-softdecode-panel">
        <div class="tv-subtitle">{{ t('common.hardwareDecodeFail') }}</div>
        <div class="tv-softdecode-msg">{{ t('common.softDecodeRebootConfirm') }}</div>
        <div class="tv-cast-actions">
          <div v-focusable="{ id: 'sd-ok' }" class="tv-chip is-active" @click="confirmSoftDecodeReboot">
            <span>{{ t('common.confirm') }}</span>
          </div>
          <div v-focusable="{ id: 'sd-cancel' }" class="tv-chip" @click="closeSoftDecode">
            <span>{{ t('common.cancel') }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 直播频道列表浮层（tvbox 式：确定键呼出，上下键选台，确认切台） -->
    <div v-if="showChannel && channelList.length" class="tv-overlay">
      <div class="tv-overlay__panel tv-channel-panel">
        <div class="tv-subtitle">
          {{ t('nav.live') }} · {{ title }}
          <div
            v-focusable="{ id: 'ch-epg' }"
            class="tv-chip"
            style="margin-left: var(--tv-spacing-md)"
            @click="openEpg"
          >
            <t-icon name="time" />
            <span>{{ t('pages.live.epgTitle') }}</span>
          </div>
        </div>
        <div class="tv-channel-list">
          <div
            v-for="(ch, chIdx) in channelList"
            :key="ch.name"
            v-focusable="{ id: `ch-${chIdx}` }"
            class="tv-channel-item"
            :class="[{ 'is-active': chIdx === channelIndex }]"
            @click="
              switchChannel(chIdx);
              showChannel = false;
              mpvVideoYield(false);
            "
          >
            <t-icon name="tv" />
            <span class="tv-channel-item__name">{{ ch.name }}</span>
            <span class="tv-channel-item__lines">{{ ch.urls.length }} 线路</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 直播 EPG 节目单浮层（当前节目高亮 + 节目单 + 日期切换） -->
    <div v-if="showEpg" class="tv-overlay">
      <div class="tv-overlay__panel tv-epg-panel">
        <div class="tv-epg-panel__header">
          <span class="tv-subtitle">{{ title }} · {{ t('pages.live.epgTitle') }}</span>
          <span class="tv-epg-panel__date">{{ epgDate }}</span>
          <div class="tv-epg-panel__dates">
            <div v-focusable="{ id: 'epg-prev' }" class="tv-chip" @click="shiftEpgDate(-1)">
              <t-icon name="chevron-left" />
              <span>{{ t('pages.live.epgPrev') }}</span>
            </div>
            <div v-focusable="{ id: 'epg-next' }" class="tv-chip" @click="shiftEpgDate(1)">
              <span>{{ t('pages.live.epgNext') }}</span>
              <t-icon name="chevron-right" />
            </div>
          </div>
        </div>
        <div v-if="epgLoading" class="tv-epg-empty">{{ t('common.loading') }}</div>
        <div v-else-if="!epgList.length" class="tv-epg-empty">{{ t('pages.live.epgEmpty') }}</div>
        <div v-else class="tv-epg-list">
          <div
            v-for="(item, idx) in epgList"
            :key="`${item.start}-${idx}`"
            v-focusable="{ id: `epg-${idx}` }"
            class="tv-epg-item"
            :class="[{ 'is-active': isEpgCurrent(item) }, { 'is-catchup': isCatchupProgram(item) }]"
            @click="playCatchup(item)"
          >
            <span class="tv-epg-item__time">{{ item.start }} - {{ item.end }}</span>
            <span class="tv-epg-item__title">{{ item.title }}</span>
            <span v-if="isCatchupProgram(item)" class="tv-epg-item__catchup">{{ t('pages.live.epgCatchup') }}</span>
          </div>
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
          <span class="tv-episode-panel__flag-name">{{ flag }}</span>
          <span v-if="flagSpeeds[flag]" class="tv-episode-panel__flag-speed">{{ flagSpeeds[flag] }}ms</span>
          <span v-else class="tv-episode-panel__flag-speed tv-episode-panel__flag-speed--checking">…</span>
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
import { PREFIX_API } from '@shared/config/env';
import { IPC_CHANNEL } from '@shared/config/ipcChannel';
import { PLAYER_TYPE } from '@shared/config/setting';
import { toHMS, toYMD } from '@shared/modules/date';
import { isPositiveFiniteNumber } from '@shared/modules/validate';
import type { IDlnaDevice } from '@shared/types/dlna';
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { fetchLiveEpg } from '@/api/live';
import { getSettingDetail } from '@/api/setting';
import type { IMultiPlayerOptions, MultiPlayerInstance } from '@/components/multi-player';
import { MultiPlayer } from '@/components/multi-player';
import { useHistory } from '@/hooks/useHistory';
import { getTvStore } from '@/store';
import { getMiniPlayerStore } from '@/store/modules/miniPlayer';
import { buildCatchupUrl } from '@/tv/catchup';
import type { TvKeyEvent } from '@/tv/keymap';
import { defaultTvKeyHandler, focusTo, setTvKeyHandler } from '@/tv/keymap';
import { parseM3uFile } from '@/tv/m3u';
import type { PlaySession, PlaySessionChannel, PlaySessionEpisode } from '@/tv/play';
import { parsePlayQuery, resolvePlayUrl } from '@/tv/play';
import { useTvSeekPreview } from '@/tv/useTvSeekPreview';
import { useTvSkipMarks } from '@/tv/useTvSkipMarks';
import { adjustTvVolume, setTvVolume, showTvVolumeOsd, tvVolume } from '@/tv/volume';
import { bridge } from '@/utils/bridge';
import { normalRequest } from '@/utils/request';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const tvStore = getTvStore();
const miniPlayerStore = getMiniPlayerStore();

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
/** 各播放源的连接速度（ms），选集面板 flagbar 展示 */
const flagSpeeds = ref<Record<string, number>>({});
/** 直播同源频道列表与当前频道下标（tvbox 式切换） */
const channels = ref<PlaySessionChannel[]>([]);
const channelIndex = ref(0);
/** 直播频道列表浮层可见性 */
const showChannel = ref(false);
/** 直播 EPG 节目单浮层（频道浮层内“节目单”入口打开） */
const showEpg = ref(false);
const epgDate = ref(toYMD());
const epgList = ref<Array<{ title: string; desc: string; start: string; end: string }>>([]);
const epgLoading = ref(false);
const episodes = computed(() => {
  const list = episodesByFlag.value[currentFlag.value] ?? [];
  return reverse.value ? [...list].reverse() : list;
});

const isPlaying = ref(false);
const isMuted = ref(false);
/** 音量源：全局 TV 音量（跨页面共享，遥控音量键直接调节） */
const volume = tvVolume;
const playbackRate = ref(1);
const currentTime = ref(0);
const duration = ref(0);
const controlsVisible = ref(false);
const showEpisode = ref(false);
const osdMsg = ref('');
const decodeSoft = ref(false);
/** 正在切换线路，避免 video:error 递归触发 */
const switchingLine = ref(false);
/** 播放器内核类型（设置中可选择西瓜/艺术/mpv），custom 外部播放器在 TV 模式下回退 artplayer */
const playerType = ref<'artplayer' | 'xgplayer' | 'mpv'>('artplayer');
/** mpv 会话态：遥控键路由 + 续播保存 */
const mpvActive = ref(false);
/** mpv 是否内嵌渲染（wid）：内嵌时 OSD 走 mpv show-text，且无独立窗口抢焦点 */
const mpvEmbedded = ref(false);
const mpvPosition = ref(0);
const mpvVolume = ref(100);
/** mpv 暂停态（状态轮询同步）：控制栏按钮 OSD 按实际动作显示播放/暂停 */
const mpvPaused = ref(false);
/** mpv 连续启动失败计数（直播自动换源防死循环：轮完所有线路即停） */
let mpvFailStreak = 0;
/** mpv 自动兜底标记：每集只回退一次（防 artplayer 失败 → mpv 失败 → 再回退死循环） */
let mpvFallbackDone = false;
/**
 * loadEpisode 串行化序号：switchLine/onMpvStatus 双触发会并发调用 loadEpisode，
 * 旧调用（await resolvePlayUrl / mpv play 期间被新调用取代）凭序号作废，避免
 * 新旧 play() 互相 reset 踩踏（表现为 spawn 后 15ms 即 exited + 换源雪崩）。
 */
let loadSeq = 0;
/** 小窗回全屏的续播起点（onMounted 消费 mini 会话时写入，loadEpisode 一次性读取后清零） */
let miniResumeAt = 0;
/** 直播数字选台：连按数字累积（如 5→52），2 秒无输入即按累积值换台 */
let digitBuffer = '';
let digitTimer: number | undefined;

/** DLNA 投屏（仅桌面壳内可用；Web/服务器模式无主进程） */
const isElectron = bridge.isElectron;
const showCast = ref(false);
/** 硬件解码失败 → 一键切软解重启确认浮层 */
const showSoftDecode = ref(false);
const castSearching = ref(false);
const castDevices = ref<IDlnaDevice[]>([]);
/** 当前投屏目标；null 表示未投屏 */
const currentCastDevice = ref<IDlnaDevice | null>(null);
let castStatusTimer: number | undefined;
/** 最近一次成功解析的播放信息（换集后更新，投屏复用） */
let lastResolved: { url: string; headers?: Record<string, string> } | null = null;

/** 站点 key（播放历史的 relateId 存的是站点 key，与桌面端一致） */
const siteKeyOf = (uuid?: string): string => tvStore.sources.find((site) => site.id === uuid)?.key ?? '';

/** 本地媒体库直链会话的历史归属键（relateId；与站点 key 区分，视频 id 已隔离条目） */
const LOCAL_RELATE_ID = 'local';

/** 当前集是否本地媒体库直链（Detail from=library：uuid='' + local 标记） */
const isLocalFile = computed(() => isFilm.value && !!session.value?.local);

/** 当前集的续播基准：与历史记录同集时的上次观看进度（起播位置与保存兜底） */
let episodeStartWatchTime = 0;

/** 影视会话（站点信息齐全，或本地媒体库直链）时才持久化播放历史（直播/解析暂不写入） */
const canPersistHistory = (): boolean =>
  isFilm.value && !!session.value?.vodId && (!!siteKeyOf(session.value.uuid) || isLocalFile.value);

const {
  historyData,
  getHistoryData: getPlayHistory,
  saveHistoryData: savePlayHistory,
  throttleSaveHistory: throttleSavePlayHistory,
} = useHistory({
  source: session,
  getQuery: (s) => ({
    relateId: s?.local ? LOCAL_RELATE_ID : siteKeyOf(s?.uuid),
    videoId: s?.vodId ?? '',
    type: 1,
  }),
  createDoc: (s) => {
    const ep = episodes.value[episodeIndex.value];
    const watch = currentTime.value;
    const dur = duration.value;
    // 刚起播尚未产生进度时沿用历史值，避免节流首拍把已有进度清零
    const watchTime = isPositiveFiniteNumber(watch) && watch > 0 ? watch : episodeStartWatchTime;
    return {
      type: 1,
      relateId: siteKeyOf(s?.uuid),
      siteSource: currentFlag.value,
      playEnd: isPositiveFiniteNumber(dur) && dur > 0 && watchTime >= dur,
      videoId: s?.vodId ?? '',
      videoImage: s?.pic || historyData.value?.videoImage || '',
      videoName: s?.name ?? '',
      videoIndex: ep ? `${ep.text}$${ep.link}` : '',
      watchTime,
      duration: isPositiveFiniteNumber(dur) ? dur : 0,
      skipTimeInStart: 0,
      skipTimeInEnd: 0,
    };
  },
});

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
let rateIndex = 2;

let hideTimer: number | undefined;
let osdTimer: number | undefined;

const isFilm = computed(() => session.value?.type === 'film');
const isLive = computed(() => session.value?.type === 'live');

/** 直播频道列表：仅供直播且带同源频道列表时展示 */
const channelList = computed(() => (isLive.value ? channels.value : []));

/**
 * 直播频道切换（tvbox 式）：重建该频道的线路集合并起播第一条线路。
 * 支持直接切换到指定频道（频道列表浮层）与相对切换（上下键）。
 */
const switchChannel = (index: number): void => {
  const list = channels.value;
  if (!list.length) return;
  const next = ((index % list.length) + list.length) % list.length;
  const ch = list[next];
  channelIndex.value = next;
  title.value = ch.name;
  episodesByFlag.value = {
    '': (ch.urls.length ? ch.urls : ['']).map((url, i) => ({ text: `${ch.name}-${i + 1}`, link: url })),
  };
  currentFlag.value = '';
  episodeIndex.value = 0;
  switchingLine.value = false;
  showOsd(ch.name, 1500);
  // mpv 会话：渲染层 OSD 被独立窗口盖住，频道名同步走 mpv show-text
  if (mpvActive.value) void bridge.mpvControl('osd', ch.name);
  loadEpisode(0);
};

/** 数字选台 OSD：渲染层 + mpv show-text 双路（独立窗口下渲染层 OSD 被 mpv 窗口盖住） */
const digitOsd = (msg: string): void => {
  showOsd(msg, 2000);
  if (mpvActive.value) void bridge.mpvControl('osd', msg);
};

/** 数字选台：按频道序号（1 起）直接切换；无效序号提示并清空缓冲 */
const digitTune = (numStr: string): void => {
  if (!isLive.value || !channelList.value.length) return;
  digitBuffer += numStr;
  if (digitTimer) window.clearTimeout(digitTimer);
  // 2 秒无后续输入即按当前缓冲选台（tvbox 式：先按 1 再按 2 = 12 频道）
  digitTimer = window.setTimeout(() => {
    const num = Number(digitBuffer);
    digitBuffer = '';
    if (!num) return;
    const idx = num - 1;
    if (idx >= 0 && idx < channelList.value.length) {
      switchChannel(idx);
    } else {
      digitOsd(`${num}`);
    }
  }, 2000);
  digitOsd(digitBuffer);
};

/** 打开 EPG 浮层（当前频道，默认今天） */
const openEpg = (): void => {
  showChannel.value = false;
  showEpg.value = true;
  epgDate.value = toYMD();
  mpvVideoYield(true);
  void loadEpg();
  requestAnimationFrame(() => focusTo('epg-prev'));
};

const closeEpg = (): void => {
  showEpg.value = false;
  mpvVideoYield(false);
  requestAnimationFrame(() => focusTo('ctrl-play'));
};

const loadEpg = async (): Promise<void> => {
  const ch = channels.value[channelIndex.value];
  if (!ch) return;
  epgLoading.value = true;
  try {
    const resp = await fetchLiveEpg(ch.name, epgDate.value);
    epgList.value = Array.isArray(resp?.data)
      ? (resp.data as Array<{ title: string; desc: string; start: string; end: string }>)
      : [];
  } catch {
    epgList.value = [];
  } finally {
    epgLoading.value = false;
  }
};

/** 前后切换 EPG 日期（原生 Date 运算，避免引入 dayjs） */
const shiftEpgDate = (delta: -1 | 1): void => {
  const d = new Date(`${epgDate.value}T00:00:00`);
  d.setDate(d.getDate() + delta);
  epgDate.value = toYMD(d);
  void loadEpg();
};

/** 节目起止时间 → 该日期的 Date（HH:MM；跨零点节目 end < start 时 end 顺延一天） */
const programDate = (time: string, dayOffset = 0): Date => {
  const [h = '0', m = '0'] = time.split(':');
  const d = new Date(`${epgDate.value}T00:00:00`);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(Number(h) || 0, Number(m) || 0, 0, 0);
  return d;
};

/** 当前频道是否支持回看（playback 模板存在） */
const catchupSupported = computed(() => {
  const ch = channels.value[channelIndex.value];
  return !!ch?.playback && !ch.playback.includes('-$');
});

/** EPG 节目是否可回看：支持回看 + 非当前日期之前的节目（过去/今天已播时段） */
const isCatchupProgram = (item: { start: string; end: string }): boolean => {
  if (!catchupSupported.value || !item.start) return false;
  const now = new Date();
  const start = programDate(item.start);
  const end = item.end ? programDate(item.end, item.end < item.start ? 1 : 0) : start;
  // 节目开始时间在过去（严格早于当前时刻）即视为可回看
  return start.getTime() < now.getTime() && start.getTime() < end.getTime();
};

/** 回看播放：用频道 playback 模板展开起止时间 → 直链起播 */
const playCatchup = (item: { title: string; start: string; end: string }): void => {
  if (!isCatchupProgram(item)) return;
  const ch = channels.value[channelIndex.value];
  if (!ch?.playback) return;
  const start = programDate(item.start);
  const end = item.end
    ? programDate(item.end, item.end < item.start ? 1 : 0)
    : new Date(start.getTime() + 30 * 60 * 1000);
  const url = buildCatchupUrl(ch.urls[0] || '', ch.playback, start, end);
  if (!url) {
    showOsd(t('pages.live.epgCatchupFail'));
    return;
  }
  // 复用直播播放：把回看直链作为唯一"线路"起播（uuid 空 → resolvePlayUrl 直通）
  episodesByFlag.value = { '': [{ text: item.title, link: url }] };
  currentFlag.value = '';
  episodeIndex.value = 0;
  switchingLine.value = false;
  closeEpg();
  showOsd(`${t('pages.live.epgCatchup')} · ${item.start}`, 1500);
  void loadEpisode(0);
};

/** 当前节目判定：HH:MM 字符串比较（零填充可直接比较；兼容跨零点节目） */
const isEpgCurrent = (item: { start: string; end: string }): boolean => {
  const now = toHMS().slice(0, 5);
  const s = item.start || '';
  const e = item.end || '';
  if (!s) return false;
  if (s <= now && (!e || e > now)) return true;
  if (s > e && (now >= s || now < e)) return true;
  return false;
};
const progressPercent = computed(() => {
  if (!duration.value) return 0;
  return Math.min(100, Math.max(0, (currentTime.value / duration.value) * 100));
});
const rateLabel = computed(() => `x${playbackRate.value}`);

/**
 * 片头/片尾记录点（按 源+影片 维度整体存储一份，对该影片所有集生效）：
 *   localStorage["tv-skip:<uuid>:<vodId>"] = { head, tail }
 */
const skipStorageKey = computed(() => {
  const s = session.value;
  if (!s) return '';
  return `tv-skip:${s.uuid || 'parse'}:${s.vodId || s.name || ''}`;
});

const { skipHeadTime, skipTailTime, load: loadSkipMarks, set: setSkipMark } = useTvSkipMarks(skipStorageKey);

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

/** mpv 内嵌子窗口让位/恢复：任何覆盖在视频上的浮层（控制栏/EPG/频道/投屏/选集/确认框）都须经此开关 */
const mpvVideoYield = (yieldToHtml: boolean): void => {
  if (!mpvActive.value || !mpvEmbedded.value) return;
  void bridge.mpvControl(yieldToHtml ? 'videoOff' : 'videoOn');
};

const showControls = (): void => {
  controlsVisible.value = true;
  mpvVideoYield(true);
  resetHideTimer();
  // 进入控制栏导航态，自动把焦点定位到播放按钮
  requestAnimationFrame(() => focusTo('ctrl-play'));
};

const hideControls = (): void => {
  controlsVisible.value = false;
  mpvVideoYield(false);
  (document.activeElement as HTMLElement | null)?.blur?.();
};

const resetHideTimer = (): void => {
  if (hideTimer) window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    if (!showEpisode.value && isPlaying.value) {
      hideControls();
    }
  }, 6000);
};

/** 防止片尾记录点触发后重复切集 */
let tailTriggered = false;

const onTimeUpdate = ({ currentTime: cur, duration: dur }: { currentTime: number; duration: number }): void => {
  currentTime.value = Number.isFinite(cur) ? cur : 0;
  duration.value = Number.isFinite(dur) ? dur : 0;

  // 持久化播放进度到历史记录（节流），供跨模式/重启后续播选集与进度
  if (canPersistHistory()) throttleSavePlayHistory();

  // 跳片尾记录点：播放进度到达记录点后自动切下一集（仅影视、非最后一集、非切换中）
  if (
    isFilm.value &&
    skipTailTime.value > 0 &&
    !tailTriggered &&
    !switchingLine.value &&
    Number.isFinite(cur) &&
    cur >= skipTailTime.value &&
    episodeIndex.value < episodes.value.length - 1
  ) {
    tailTriggered = true;
    showOsd(`${t('common.skipTail')} ${t('common.autoNext')}`, 1500);
    playIndex(episodeIndex.value + 1);
  }
};

/** 旁挂字幕（本地媒体库会话）：按当前集视频路径探测同名 .srt/.ass，命中注入 artplayer 原生字幕 */
const LOCAL_SUB_EXTS = ['srt', 'ass'] as const;
/** 已探测过的集：idx → 字幕 URL（''=确认无旁挂字幕），避免换集/重进重复探测 */
const localSubCache = new Map<number, string>();

/** 从本地文件直链（/v1/file/stream?path=…）还原绝对路径 */
const localFilePathOf = (link?: string): string => {
  if (!link) return '';
  try {
    return new URL(link, window.location.origin).searchParams.get('path') ?? '';
  } catch {
    return '';
  }
};

const applyLocalSubtitle = (url: string, ext: 'srt' | 'ass'): void => {
  try {
    player()?.instance?.()?.subtitle?.switch?.(url, { type: ext });
  } catch {
    // 注入失败不影响播放
  }
};

/** 旁挂字幕开关（本地媒体库会话；默认开） */
const localSubtitleOn = ref(true);

const toggleLocalSubtitle = (): void => {
  localSubtitleOn.value = !localSubtitleOn.value;
  showOsd(localSubtitleOn.value ? t('common.subtitleOn') : t('common.subtitleOff'), 1200);
  try {
    const ins = player()?.instance?.();
    if (!ins?.subtitle) return;
    if (localSubtitleOn.value) {
      ins.subtitle.show?.();
      // 恢复当前集字幕（缓存命中直接注入，否则交给下一集加载探测）
      const idx = episodeIndex.value;
      const cached = localSubCache.get(idx);
      if (cached) applyLocalSubtitle(cached, cached.endsWith('.ass') ? 'ass' : 'srt');
    } else {
      ins.subtitle.hide?.();
    }
  } catch {
    // 内核不支持即时显隐：开关在下一集加载时生效
  }
};

const loadLocalSubtitle = async (idx: number): Promise<void> => {
  if (!isLocalFile.value || !localSubtitleOn.value || idx < 0) return;
  const cached = localSubCache.get(idx);
  if (cached !== undefined) {
    if (cached) applyLocalSubtitle(cached, cached.endsWith('.ass') ? 'ass' : 'srt');
    return;
  }
  // 先占位，避免并发重复探测
  localSubCache.set(idx, '');
  const filePath = localFilePathOf(episodes.value[idx]?.link);
  if (!filePath) return;
  const base = filePath.replace(/\.[^.\\/]+$/, '');
  for (const ext of LOCAL_SUB_EXTS) {
    const subUrl = `${PREFIX_API}/v1/file/stream?path=${encodeURIComponent(`${base}.${ext}`)}`;
    try {
      // Range 0 字节探测存在性（正文由 artplayer 自行拉取解析）
      const resp = await fetch(subUrl, { headers: { Range: 'bytes=0-1' } });
      if (!resp.ok) continue;
      localSubCache.set(idx, subUrl);
      applyLocalSubtitle(subUrl, ext);
      return;
    } catch {
      continue;
    }
  }
};

/**
 * 给播放器内核实例挂事件。
 *
 * 换集/换线路走 multi-player 的 switchUrl 复用路径（不重建实例），
 * 必须按实例幂等：只在实例变化时绑定一次，否则处理器逐集累积，
 * video:ended 会并发触发多次自动切集、video:error 多次切线。
 */
let attachedInstance: any = null;

const attachInstanceEvents = (): void => {
  const ins = player()?.instance?.() as any;
  if (!ins || ins === attachedInstance) return;
  attachedInstance = ins;
  ins.on?.('video:playing', () => {
    isPlaying.value = true;
    clearLineTimeout();
    resetHideTimer();
    // 延迟检测视频轨是否成功解码：
    // HEVC (H.265) 编码的直播流在 Chromium MSE 下视频轨无法解码，
    // 音频轨正常 → 表现为"只有声音没有图像"且不触发 video:error，
    // 需要主动检查 videoWidth 并在多线路时自动切换。
    scheduleNoVideoCheck();
    // 旁挂字幕（本地媒体库会话）：起播即探测当前集同名 srt/ass 并注入
    void loadLocalSubtitle(episodeIndex.value);
  });
  ins.on?.('video:pause', () => {
    isPlaying.value = false;
  });
  ins.on?.('video:ended', () => {
    isPlaying.value = false;
    // 播完立即落库，标记 playEnd（时间更新里的节流可能来不及收尾）
    if (canPersistHistory()) savePlayHistory();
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
    if (total <= 1) {
      // 单文件/本地直链：无线路可换——先尝试 mpv 自动兜底（内置内核播不动
      // 的流 mpv 大概率可播），已兜底过则明确提示，避免静默白屏
      // （文件被删/移动、格式不支持等都会走到这里）
      fallbackToMpv();
      if (playerType.value !== PLAYER_TYPE.MPV) {
        showOsd(isLive.value ? t('common.hardwareDecodeFail') : t('common.playError'), 4000);
      }
      return;
    }
    const next = episodeIndex.value + 1;
    if (next < total) {
      switchingLine.value = true;
      showOsd(`${t('common.lineFailed')} → ${next + 1}/${total}`, 1500);
      playIndex(next);
    } else {
      // 线路轮完仍全部失败：不提示后停摆，直接 mpv 兜底重试当前集
      fallbackToMpv();
      if (playerType.value !== PLAYER_TYPE.MPV) {
        showOsd(t('common.allLinesFailed'), 2000);
      }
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
      // 线路轮完仍超时：mpv 兜底重试当前集（已兜底过才提示）
      fallbackToMpv();
      if (playerType.value !== PLAYER_TYPE.MPV) {
        showOsd(t('common.allLinesFailed'), 2000);
      }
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
  // 仅直播场景需要检测：点播有 video:ended/error 兜底；
  // 单线路直播同样检测——VAAPI 硬解失败时 videoWidth 保持 0 且不触发 video:error，
  // 不检查就会永久黑屏（M2b udpxy 单线路源实测场景）
  if (!isLive.value) return;
  noVideoCheckTimer = window.setTimeout(() => {
    if (switchingLine.value) return;
    const ins = player()?.instance?.() as any;
    const video = ins?.video as HTMLVideoElement | undefined;
    const width = video?.videoWidth ?? 0;
    // videoWidth 为 0 说明视频轨没有解码成功（HEVC/隔行等编码硬解失败），只有音频在播
    if (width > 0) return;
    const total = episodes.value.length;
    const next = episodeIndex.value + 1;
    if (next < total) {
      switchingLine.value = true;
      showOsd(`${t('common.lineNoVideo')} → ${next + 1}/${total}`, 1500);
      playIndex(next);
    } else {
      // 全部/单线路无图像：视频轨不被 Chromium 硬解支持（隔行/HEVC 等），
      // 先 mpv 自动兜底（FFmpeg 解码兼容），已兜底过才提示手动处理
      fallbackToMpv();
      if (playerType.value !== PLAYER_TYPE.MPV) {
        showOsd(t('common.hardwareDecodeFail'), 3000);
        requestSoftDecodeReboot();
      }
    }
  }, NO_VIDEO_CHECK_DELAY);
};

const clearNoVideoCheck = (): void => {
  if (noVideoCheckTimer !== undefined) {
    window.clearTimeout(noVideoCheckTimer);
    noVideoCheckTimer = undefined;
  }
};

/** 弹出"切 mpv"确认浮层（仅 Electron 壳内且内置内核硬解失败时；否则仅 OSD 提示已显示） */
const requestSoftDecodeReboot = (): void => {
  if (!isElectron) return;
  showSoftDecode.value = true;
  mpvVideoYield(true);
  requestAnimationFrame(() => focusTo('sd-ok'));
};

/** 关闭确认浮层（取消/已处理） */
const closeSoftDecode = (): void => {
  showSoftDecode.value = false;
  mpvVideoYield(false);
  requestAnimationFrame(() => focusTo('ctrl-play'));
};

/**
 * 确认切 mpv 播放：把当前集交给外置 mpv（FFmpeg 解码，兼容隔行/特殊编码，VAAPI 硬解失败场景实测可播）。
 * 复用 loadEpisode 的 PLAYER_TYPE.MPV 分支（uuid 空直通 resolvePlayUrl → bridge.mpvControl('play')），
 * 无需重启应用，即时生效。
 */
const confirmSoftDecodeReboot = async (): Promise<void> => {
  showSoftDecode.value = false;
  playerType.value = PLAYER_TYPE.MPV;
  // 销毁内置内核实例（同 fallbackToMpv：mpv 分支不经过 create，旧实例必须显式清理）
  player()?.destroy();
  attachedInstance = null;
  isPlaying.value = false;
  showOsd(t('common.softDecodeRebooting'), 1500);
  void loadEpisode(episodeIndex.value);
};

/**
 * mpv 自动兜底：内置内核（artplayer/xgplayer）播不动当前集时（video:error /
 * 无视频轨 / 直播线路轮完仍失败），不经确认框直接切 mpv 重放当前集。
 * 每集只兜底一次（mpvFallbackDone）：mpv 也失败则走它自身的失败提示/换源，
 * 不再回到内置内核，避免两内核互切死循环。手动切回内置内核（设置/换源重进）
 * 时标记复位，下一集重新获得兜底机会。
 */
const fallbackToMpv = (): void => {
  if (mpvFallbackDone || playerType.value === PLAYER_TYPE.MPV) return;
  mpvFallbackDone = true;
  playerType.value = PLAYER_TYPE.MPV;
  // 销毁内置内核实例：loadEpisode 的 mpv 分支在 create 之前 return，
  // 不销毁则旧 artplayer/xgplayer 残留（可能继续解码音频 → 双声，且占解码资源）
  player()?.destroy();
  attachedInstance = null;
  isPlaying.value = false;
  showOsd(t('common.fallbackToMpv'), 2000);
  // 以当前播放位置续播（点播）；直播 startFrom 无意义但无害
  void loadEpisode(episodeIndex.value, currentTime.value > 1 ? currentTime.value : undefined);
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

const loadEpisode = async (index: number, startFrom?: number): Promise<void> => {
  const seq = ++loadSeq;
  const s = session.value;
  if (!s) return;
  const ep = episodes.value[index];
  if (!ep) return;

  // 先复位片尾触发标记：resolve 失败早退时也不能让上一次的标记卡死后续自动切集
  tailTriggered = false;
  // 新集重置 mpv 兜底标记：每集都有一次独立的兜底机会（换集/手动换线路均算新集）
  mpvFallbackDone = false;

  const resolved = await resolvePlayUrl(s.uuid, currentFlag.value, ep.link);
  // 已被更新的调用取代（并发换源）：本调用的播放请求作废，避免新旧 play() 互相 reset
  if (seq !== loadSeq) return;
  if (!resolved.url) {
    showOsd(t('pages.player.message.noPlayUrl'));
    return;
  }
  // 供投屏复用：把当前直链与上游 headers 暂存
  lastResolved = { url: resolved.url, headers: resolved.headers };

  episodeIndex.value = index;
  tvStore.markPlayed(s.vodId ?? '', `${ep.text}$${ep.link}`);
  switchingLine.value = false;
  clearNoVideoCheck();

  // 同一集的历史进度作为起播基准（换集/首播则为 0）；
  // startFrom（软硬解切换等就地重建场景）优先：以当前播放位置续播，避免从头开始
  const epKeyCurrent = `${ep.text}$${ep.link}`;
  const historyWatch = historyData.value?.videoIndex === epKeyCurrent ? Number(historyData.value?.watchTime) : 0;
  episodeStartWatchTime =
    typeof startFrom === 'number' && isPositiveFiniteNumber(startFrom)
      ? startFrom
      : isPositiveFiniteNumber(historyWatch)
        ? historyWatch
        : 0;

  const options: Partial<IMultiPlayerOptions> = {
    container: 'tv-player-mse',
    url: resolved.url,
    type: decodeSoft.value ? 'hls' : 'auto',
    isLive: isLive.value,
    next: false,
    autoplay: true,
    // 片头记录点直接作为起播时间（新建内核路径原生生效）；
    // 复用内核路径（switchUrl）会忽略 startTime，由 scheduleSkipHead 兜底
    startTime: !isLive.value ? Math.max(skipHeadTime.value, episodeStartWatchTime) : 0,
    headers: resolved.headers,
  };

  // mpv 外置播放器：跳过 MultiPlayer 内核，走 IPC 控制
  if (playerType.value === PLAYER_TYPE.MPV) {
    mpvActive.value = true;
    // isLive 透传：直播断流即退出（keep-open=no），状态回传后可自动换源；
    // hot 透传：直播换台/换线路时进程存活则 loadfile 原地换 URL（不重启不闪屏），
    // 与内置播放器"不关闭播放器直接切台"体验一致
    const ok = await bridge.mpvControl('play', {
      url: resolved.url,
      headers: resolved.headers,
      isLive: isLive.value,
      hot: mpvActive.value && isLive.value,
    });
    // await 期间可能已被更新的换源调用取代：作废本次结果，避免旧失败再触发一轮换源
    if (seq !== loadSeq) return;
    if (!ok) {
      // 启动/加载失败（mpv 缺失、URL 打不开、超时）：明确提示，避免"打不开"黑屏静默
      mpvActive.value = false;
      mpvEmbedded.value = false;
      if (isLive.value && episodes.value.length > 1 && mpvFailStreak < episodes.value.length) {
        // 直播：自动切下一线路（有线路可换时）；轮完所有线路仍失败则停止并提示
        mpvFailStreak += 1;
        switchLine(1);
      } else {
        mpvFailStreak = 0;
        showOsd(t('common.playError'), 4000);
      }
      return;
    }
    mpvFailStreak = 0;
    episodeIndex.value = index;
    tvStore.markPlayed(s.vodId ?? '', `${ep.text}$${ep.link}`);
    switchingLine.value = false;
    clearNoVideoCheck();
    return;
  }

  // 从 mpv 会话切回内置内核：停止旧 mpv 并保存续播
  if (mpvActive.value) {
    mpvActive.value = false;
    void bridge.mpvControl('stop');
  }

  await player()?.create(options, playerType.value);
  attachInstanceEvents();
  startLineTimeout();
  syncAudioState();

  if (!isLive.value) {
    player()?.setPlaybackRate(playbackRate.value);
  }

  // 跳片头记录点：换集/换源后自动从片头记录点继续播放
  scheduleSkipHead();
};

/** 回读内核真实音量/静音态（内核创建时会从本地存储恢复，与页面初值可能不一致） */
const syncAudioState = (): void => {
  const vol = Number(player()?.volume?.());
  // 内核未就绪时 volume() 兜底返回 0，避免把显示音量清零
  if (Number.isFinite(vol) && vol > 0) setTvVolume(vol);
  isMuted.value = !!player()?.muted?.();
};

const togglePlay = (): void => {
  // mpv 会话：控制栏按钮统一路由 mpvControl（内嵌后控制栏可呼出，见 handleTvKey menu）
  if (mpvActive.value) {
    void bridge.mpvControl('togglePlay');
    // OSD 显示即将进入的状态（当前暂停 → 将播放）
    void bridge.mpvControl('osd', mpvPaused.value ? t('common.play') : t('common.pause'));
    return;
  }
  player()?.togglePlay();
};

const seekBy = (delta: number): void => {
  if (mpvActive.value) {
    const next = Math.max(0, currentTime.value + delta);
    void bridge.mpvControl('seek', next);
    void bridge.mpvControl('osd', `${delta > 0 ? '+' : ''}${delta}s  ${formatTime(next)}`);
    return;
  }
  const next = Math.max(0, Math.min(duration.value || 0, currentTime.value + delta));
  player()?.seek(next);
  showOsd(`${delta > 0 ? '+' : ''}${delta}s  ${formatTime(next)}`);
};

const changeVolume = (delta: number): void => {
  // mpv 会话：音量直控 mpv（0-130，OSD 走 mpv show-text）
  if (mpvActive.value) {
    mpvAdjustVolume(delta > 0 ? 5 : -5);
    return;
  }
  // 经全局音量通道调节：更新共享音量、本地持久化并弹出音量条 OSD
  const next = adjustTvVolume(delta);
  player()?.setVolume(next);
  if (next > 0 && isMuted.value) {
    isMuted.value = false;
    player()?.setMuted(false);
  }
};

const toggleMute = (): void => {
  isMuted.value = !isMuted.value;
  player()?.setMuted(isMuted.value);
  showOsd(isMuted.value ? t('common.muted') : `${t('common.volume')} ${Math.round(volume.value * 100)}%`);
};

/* ---------- 语音遥控播放控制意图（TvVoiceControl 派发） ---------- */
/** pause/resume/volume/mute/fullscreen：直接映射播放控制函数；mpv 会话同链路 */
const onVoiceIntent = (event: Event): void => {
  const detail = (event as CustomEvent).detail as { kind?: string } | undefined;
  if (!detail) return;
  switch (detail.kind) {
    case 'pause':
    case 'resume':
      togglePlay();
      break;
    case 'volumeUp':
      changeVolume(0.05);
      break;
    case 'volumeDown':
      changeVolume(-0.05);
      break;
    case 'mute':
      toggleMute();
      break;
    case 'fullscreen':
      // 小窗回全屏场景：通知TvLayout（若在播放页则等效于退出小窗语义已由路由处理）
      showControls();
      break;
    default:
      break;
  }
};
window.addEventListener('tv-voice-intent', onVoiceIntent);

/** mpv 会话音量增减：直控 mpv（0-130）；同时弹出全局音量 OSD 动画
 * （与内置播放器/菜单按钮一致的 TvVolumeOsd），并经 mpv show-text 双路提示
 * （独立窗口时渲染层 OSD 可能被 mpv 窗口盖住，内嵌时两者都可见） */
const mpvAdjustVolume = (delta: number): void => {
  mpvVolume.value = Math.max(0, Math.min(130, mpvVolume.value + delta));
  void bridge.mpvControl('setVolume', mpvVolume.value);
  showTvVolumeOsd(mpvVolume.value / 130);
  void bridge.mpvControl('osd', `${t('common.volume')} ${Math.round(mpvVolume.value / 130)}%`);
};

const cycleRate = (): void => {
  rateIndex = (rateIndex + 1) % RATES.length;
  playbackRate.value = RATES[rateIndex];
  player()?.setPlaybackRate(playbackRate.value);
  showOsd(`${t('common.playbackRate')} x${playbackRate.value}`);
};

const cycleDecode = (): void => {
  decodeSoft.value = !decodeSoft.value;
  const index = episodeIndex.value;
  // 软/硬解切换会重建内核：就地重建时以当前播放位置续播（从头 1s 内则回退历史基准）
  const resumeFrom = currentTime.value;
  showOsd(decodeSoft.value ? t('common.decodeSoft') : t('common.decodeAuto'));
  loadEpisode(index, resumeFrom > 1 ? resumeFrom : undefined);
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
  showOsd(`${t('common.source')}: ${flag}`, 1200);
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

/** 测量单个播放源当前集的连接速度（ms），失败记 0（模板显示 …） */
const measureFlagSpeed = async (flag: string): Promise<void> => {
  const list = episodesByFlag.value[flag] ?? [];
  const ep = list[Math.min(episodeIndex.value, list.length - 1)] ?? list[0];
  if (!ep?.link) {
    flagSpeeds.value[flag] = 0;
    return;
  }
  try {
    const start = Date.now();
    await normalRequest.request({ url: ep.link, method: 'GET', headers: { Range: 'bytes=0-1' } });
    flagSpeeds.value[flag] = Date.now() - start;
  } catch {
    flagSpeeds.value[flag] = 0;
  }
};

/** 打开选集面板时逐源测速（并发，不阻塞 UI） */
const measureAllFlagSpeeds = (): void => {
  flagSpeeds.value = {};
  for (const flag of flagList.value) {
    measureFlagSpeed(flag);
  }
};

const showEpisodePanel = (): void => {
  showEpisode.value = true;
  mpvVideoYield(true);
  if (hideTimer) window.clearTimeout(hideTimer);
  measureAllFlagSpeeds();
  requestAnimationFrame(() => focusTo('pep-0'));
};

/** 跳片头：点击记录当前位置为片头起点（再次点击取消），对该影片所有集生效 */
const skipHead = (): void => {
  // 已记录 → 取消
  if (skipHeadTime.value > 0) {
    setSkipMark('head', 0);
    showOsd(`${t('common.skipHead')} ${t('common.cancel')}`, 1200);
    return;
  }
  const time = currentTime.value;
  if (time <= 0) return;
  setSkipMark('head', time);
  showOsd(`${t('common.skipHead')} ${formatTime(time)}`, 1500);
};

/** 跳片尾：点击记录当前位置为片尾起点（再次点击取消），对该影片所有集生效 */
const skipTail = (): void => {
  // 已记录 → 取消
  if (skipTailTime.value > 0) {
    setSkipMark('tail', 0);
    showOsd(`${t('common.skipTail')} ${t('common.cancel')}`, 1200);
    return;
  }
  const time = currentTime.value;
  if (time <= 0) return;
  setSkipMark('tail', time);
  showOsd(`${t('common.skipTail')} ${formatTime(time)}`, 1500);
};

/** ================ DLNA 投屏（桌面壳内可用） ================ */

const stopCastPoll = (): void => {
  if (castStatusTimer !== undefined) {
    window.clearInterval(castStatusTimer);
    castStatusTimer = undefined;
  }
};

const searchCastDevices = async (): Promise<void> => {
  castSearching.value = true;
  try {
    const devices = await window.electron.ipcRenderer.invoke(IPC_CHANNEL.DLNA_SEARCH);
    castDevices.value = Array.isArray(devices) ? devices : [];
  } catch {
    castDevices.value = [];
  } finally {
    castSearching.value = false;
    requestAnimationFrame(() => {
      focusTo(castDevices.value.length ? 'cdev-0' : 'btn-cast-refresh');
    });
  }
};

const openCastPanel = (): void => {
  showCast.value = true;
  mpvVideoYield(true);
  searchCastDevices();
};

const closeCastPanel = (): void => {
  showCast.value = false;
  mpvVideoYield(false);
};

/** 投到选中设备：主进程转局域网流代理地址后 SetAVTransportURI+Play */
const castTo = async (device: IDlnaDevice): Promise<void> => {
  if (!lastResolved?.url) {
    showOsd(t('pages.player.message.noPlayUrl'));
    return;
  }
  const ep = episodes.value[episodeIndex.value];
  try {
    const ok = await window.electron.ipcRenderer.invoke(IPC_CHANNEL.DLNA_CAST, {
      deviceId: device.id,
      url: lastResolved.url,
      headers: lastResolved.headers ?? {},
      title: `${title.value}${ep ? ` · ${ep.text}` : ''}`,
    });
    if (!ok) throw new Error('cast rejected');
    currentCastDevice.value = device;
    // 本地静默暂停，避免电视/本机双声
    player()?.pause();
    isPlaying.value = false;
    showOsd(`${t('common.cast')}: ${device.name}`, 2000);
    stopCastPoll();
    castStatusTimer = window.setInterval(async () => {
      const status = await window.electron.ipcRenderer.invoke(IPC_CHANNEL.DLNA_STATUS);
      if (status?.connected && status.state === 'PLAYING') showOsd(t('common.castPlaying'), 1200);
      if (!status?.connected) stopCastPoll();
    }, 8000);
  } catch {
    showOsd(t('common.castFailed'), 1500);
  }
};

const stopCast = async (): Promise<void> => {
  try {
    await window.electron.ipcRenderer.invoke(IPC_CHANNEL.DLNA_CONTROL, 'stop');
  } finally {
    currentCastDevice.value = null;
    stopCastPoll();
    showOsd(t('common.castStopped'), 1500);
  }
};

/**
 * 片头记录点应用（选集加载后调用）：自动 seek 到片头记录点。
 *
 * 不能只在 create 时传 startTime：
 * 1. 复用内核的换集路径（switchUrl）不会应用 startTime；
 * 2. 实例 metadata 未就绪时 seek 会被静默忽略（慢源加载常见）。
 * 因此轮询等待 duration 就绪后再 seek；已就位则跳过，避免重复 OSD。
 */
let skipSeekGen = 0;

const scheduleSkipHead = (): void => {
  const time = skipHeadTime.value;
  if (!isFilm.value || time <= 0) return;
  const gen = ++skipSeekGen;
  let tries = 0;
  const trySeek = (): void => {
    // 已切换到其它集/销毁：作废本轮轮询
    if (gen !== skipSeekGen) return;
    const tm = player()?.time?.() as { currentTime?: number; duration?: number } | undefined;
    const dur = Number(tm?.duration);
    // metadata 未就绪（duration 不可用）：继续等，最多约 10s
    if (!Number.isFinite(dur) || dur <= 0) {
      if (++tries <= 40) window.setTimeout(trySeek, 250);
      return;
    }
    // 记录点超出本集时长（各集时长不一）或已就位：不 seek
    if (time >= dur || Number(tm?.currentTime) >= time - 1.5) return;
    player()?.seek(time);
    showOsd(`${t('common.skipHead')} ${formatTime(time)}`, 1000);
  };
  window.setTimeout(trySeek, 300);
};

const goBack = (): void => {
  router.back();
};

/** 最小化到小窗：仅内置播放器（mpv 独立窗口/X11 --wid 限制不支持）。
 * 把会话 + 已解析直链 + 当前进度快照进 miniPlayer store，
 * 销毁本地播放器后返回——TvLayout 右下角 mini 组件从 store 续播。 */
const minimizeToMini = (): void => {
  if (mpvActive.value || !lastResolved?.url || !session.value) return;
  miniPlayerStore.set({
    session: { ...session.value },
    url: lastResolved.url,
    headers: lastResolved.headers,
    startAt: currentTime.value || 0,
    episodeText: episodes.value[episodeIndex.value]?.text || '',
  });
  savePlayHistory();
  player()?.destroy();
  router.back();
};

/**
 * 长按快进/快退的连续触发调度（点按跳 10s / 长按滑动预览、松手落点）。
 */
const {
  start: startSeekPreview,
  onKeyUp: onSeekKeyUp,
  stop: stopSeekLoop,
} = useTvSeekPreview({
  getTime: () => currentTime.value,
  getDuration: () => duration.value,
  seek: (target) => player()?.seek(target),
  showOsd,
});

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
  // 频道列表浮层态：方向/确认在列表内导航，menu/back 关闭
  if (showChannel.value) {
    switch (event) {
      case 'move-up':
      case 'move-down':
      case 'move-left':
      case 'move-right':
      case 'confirm':
        defaultTvKeyHandler(event, raw);
        return;
      case 'back':
      case 'menu':
        showChannel.value = false;
        mpvVideoYield(false);
        raw.preventDefault();
        return;
    }
  }

  // EPG 节目单浮层态：方向/确认在节目单内导航，menu/back 关闭
  if (showEpg.value) {
    switch (event) {
      case 'move-up':
      case 'move-down':
      case 'move-left':
      case 'move-right':
      case 'confirm':
        defaultTvKeyHandler(event, raw);
        return;
      case 'back':
      case 'menu':
        closeEpg();
        raw.preventDefault();
        return;
    }
  }

  // 软解重启确认浮层态：方向/确认在浮层内导航，back/menu 关闭
  if (showSoftDecode.value) {
    switch (event) {
      case 'move-up':
      case 'move-down':
      case 'move-left':
      case 'move-right':
      case 'confirm':
        defaultTvKeyHandler(event, raw);
        return;
      case 'back':
      case 'menu':
        closeSoftDecode();
        raw.preventDefault();
        return;
    }
  }

  // 投屏面板态：方向/确认在浮层内导航，menu/back 关闭
  if (showCast.value) {
    switch (event) {
      case 'move-up':
      case 'move-down':
      case 'move-left':
      case 'move-right':
      case 'confirm':
        defaultTvKeyHandler(event, raw);
        return;
      case 'back':
      case 'menu':
        closeCastPanel();
        raw.preventDefault();
        return;
    }
  }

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
        // 关闭控制栏并恢复 mpv 视频子窗口（呼出时曾 videoOff 让位）
        hideControls();
        raw.preventDefault();
        return;
    }
  }

  // mpv 外置播放器会话：遥控键按 mpv 键位规则转发（keypress 等价在 mpv 窗口按键，
  // 走 mpv 自带 keybind：LEFT/RIGHT 快退快进 10s、SPACE 暂停；mpv 侧 OSD 自动显示）
  if (mpvActive.value) {
    switch (event) {
      case 'confirm':
        void bridge.mpvControl('keypress', 'SPACE');
        raw.preventDefault();
        return;
      case 'move-left':
        void bridge.mpvControl('keypress', 'LEFT');
        raw.preventDefault();
        return;
      case 'move-right':
        void bridge.mpvControl('keypress', 'RIGHT');
        raw.preventDefault();
        return;
      case 'move-up':
      case 'volume-up':
        mpvAdjustVolume(5);
        raw.preventDefault();
        return;
      case 'move-down':
      case 'volume-down':
        mpvAdjustVolume(-5);
        raw.preventDefault();
        return;
      case 'menu':
        // menu 呼出控制栏（与内置内核一致）：控制栏按钮经 mpvControl 路由（见下方各 handler）
        showControls();
        raw.preventDefault();
        return;
      case 'back':
        savePlayHistory();
        mpvActive.value = false;
        mpvEmbedded.value = false;
        void bridge.mpvControl('stop');
        raw.preventDefault();
        return;
    }
  }

  // 播放态
  switch (event) {
    case 'move-up':
      // 直播：tvbox 式上下键切换频道；影视：切换上一集
      if (isLive.value && channelList.value.length > 1) {
        switchChannel(channelIndex.value - 1);
      } else if (isFilm.value) {
        prevEpisode();
      }
      raw.preventDefault();
      break;
    case 'move-down':
      // 直播：tvbox 式上下键切换频道；影视：切换下一集
      if (isLive.value && channelList.value.length > 1) {
        switchChannel(channelIndex.value + 1);
      } else if (isFilm.value) {
        nextEpisode();
      }
      raw.preventDefault();
      break;
    case 'volume-up':
      changeVolume(0.05);
      raw.preventDefault();
      break;
    case 'volume-down':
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
      // 直播且带频道列表：确定键呼出频道列表（tvbox 式）；否则播放/暂停
      if (isLive.value && channelList.value.length > 1) {
        showChannel.value = true;
        mpvVideoYield(true);
        requestAnimationFrame(() => focusTo(`ch-${channelIndex.value}`));
      } else {
        togglePlay();
      }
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
      episodesByFlag: { '': [{ text: t('common.featureFilm'), link: url }] },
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
  // 直播同源频道列表：供播放界面 tvbox 式切换频道
  channels.value = Array.isArray(s.channels) ? s.channels : [];

  // 小窗回全屏：消费 mini 会话的进度（同名会话且进度有效则从该点续播）
  const mini = miniPlayerStore.consume();
  if (mini && mini.session.name === s.name && mini.startAt > 1) {
    miniResumeAt = mini.startAt;
  }

  // M3U 直播源：若频道列表为空且配置了本地 M3U 文件，解析加载
  if (isLive.value && channels.value.length === 0) {
    try {
      const liveResp = await getSettingDetail('live');
      const m3uPath = liveResp?.data?.m3u ?? liveResp?.m3u;
      if (m3uPath && typeof m3uPath === 'string' && m3uPath.trim()) {
        const m3uChannels = await parseM3uFile(m3uPath.trim());
        if (m3uChannels.length) {
          channels.value = m3uChannels;
        }
      }
    } catch {
      // M3U 加载失败静默降级
    }
  }
  channelIndex.value = typeof s.channelIndex === 'number' && s.channelIndex >= 0 ? s.channelIndex : episodeIndex.value;
  // 恢复该影片的历史片头/片尾记录点（须在首次 loadEpisode 前，起播即生效）
  loadSkipMarks();
  restoreHandler = setTvKeyHandler(handleTvKey);

  // 读取播放器内核设置（西瓜/艺术），custom 回退 artplayer
  try {
    const playerResp = await getSettingDetail('player');
    const type = playerResp?.data?.type ?? playerResp?.type;
    if (type === 'xgplayer' || type === 'artplayer' || type === 'mpv') playerType.value = type;
  } catch {
    // 读取失败用默认 artplayer
  }

  // mpv 状态订阅：进度/音量同步，退出时保存续播
  bridge.onMpvStatus((status) => {
    if (!mpvActive.value) return;
    // 独立窗口按键回传（mpv input.conf script-message）：走与遥控一致的语义处理
    if (status.key) {
      if (status.key === 'up') {
        if (isLive.value && channelList.value.length > 1) switchChannel(channelIndex.value - 1);
        else if (isFilm.value) prevEpisode();
      } else if (status.key === 'down') {
        if (isLive.value && channelList.value.length > 1) switchChannel(channelIndex.value + 1);
        else if (isFilm.value) nextEpisode();
      } else if (status.key === 'volume-up' || status.key === 'volume-down') {
        mpvAdjustVolume(status.key === 'volume-up' ? 5 : -5);
      } else if (status.key === 'mute') {
        mpvVolume.value = mpvVolume.value > 0 ? 0 : 100;
        void bridge.mpvControl('setVolume', mpvVolume.value);
        void bridge.mpvControl(
          'osd',
          mpvVolume.value > 0
            ? `${t('common.volume')} ${Math.round((mpvVolume.value / 130) * 100)}%`
            : t('common.muted'),
        );
      }
    }
    // 数字键回传：直播数字选台（tvbox 式连按累积）
    if (status.digit) digitTune(status.digit);
    mpvPosition.value = status.position ?? mpvPosition.value;
    mpvVolume.value = status.volume ?? mpvVolume.value;
    mpvPaused.value = !!status.paused;
    currentTime.value = status.position ?? currentTime.value;
    if (status.duration && status.duration > 0) duration.value = status.duration;
    mpvEmbedded.value = !!status.embedded;
    if (!status.running) {
      // 用户主动关闭（遥控 back/menu 停止、mpv q 键/关窗）：直接结束会话，
      // 不走自动换源——否则关掉后又被立即重开（自动换源只针对断流/异常退出）
      if (status.userClosed) {
        savePlayHistory();
        mpvActive.value = false;
        mpvEmbedded.value = false;
        return;
      }
      // 直播断流/异常退出（keep-open=no 使 mpv 直接退出）：有线路可换时自动换源，
      // 轮完所有线路仍失败则保存续播并结束会话；用户主动 back/menu 退出时
      // mpvActive 已先置 false，这里不会重复触发
      // 注意：play() 启动失败路径（loadEpisode !ok）已把 mpvActive 置 false 并换源，
      // 这里凭 mpvActive 状态避免双触发（否则一条失败线路会连跳两条）
      if (mpvActive.value && isLive.value && episodes.value.length > 1 && mpvFailStreak < episodes.value.length) {
        mpvFailStreak += 1;
        switchLine(1);
        return;
      }
      savePlayHistory();
      mpvActive.value = false;
      mpvEmbedded.value = false;
    }
  });

  // 影视会话：预载持久化播放历史（选集/进度续播与回写都依赖它，须在首集起播前完成）
  if (s.type === 'film' && s.vodId) {
    await tvStore.ensureSites();
    if (siteKeyOf(s.uuid) || s?.local) await getPlayHistory();
  }

  // 小窗回全屏：mini 进度优先于历史续播点（一次性消费，避免下次进入再触发）
  const resumeFrom = miniResumeAt > 1 ? miniResumeAt : undefined;
  miniResumeAt = 0;
  await loadEpisode(episodeIndex.value, resumeFrom);
  showControls();
  requestAnimationFrame(() => {
    focusTo('ctrl-play');
  });
  // 松开左右方向键 → 结束长按 seek 预览（点按立即跳 / 长按 seek 到最终位置）
  window.addEventListener('keyup', onSeekKeyUp);
});

onBeforeUnmount(() => {
  window.removeEventListener('tv-voice-intent', onVoiceIntent);
  // 卸载时立即落盘播放进度（节流可能未触发），确保续播可用
  if (canPersistHistory()) savePlayHistory();
  restoreHandler?.();
  window.removeEventListener('keyup', onSeekKeyUp);
  stopSeekLoop();
  skipSeekGen++; // 作废未完成的片头 seek 轮询
  clearLineTimeout();
  clearNoVideoCheck();
  stopCastPoll(); // 清理投屏状态轮询（电视端继续播，仅停止本地跟踪）
  if (hideTimer) window.clearTimeout(hideTimer);
  if (osdTimer) window.clearTimeout(osdTimer);
  if (digitTimer) window.clearTimeout(digitTimer);
  // 退出前把最终进度落库（跳过节流）
  if (canPersistHistory()) savePlayHistory();
  player()?.destroy();
});
</script>
