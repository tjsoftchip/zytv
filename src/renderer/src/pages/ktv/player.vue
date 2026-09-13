<template>
  <div class="ktv-player" :class="{ 'ktv-player--tv': isTv }">
    <div class="player-header">
      <button type="button" class="back-btn" title="返回" @click="goBack">
        <rollback-icon />
      </button>
      <!-- 歌名：桌面保持 ellipsis；TV 下内层 .song-name__text 承载自动滚动以完整显示全名 -->
      <span ref="titleEl" class="song-name">
        <span v-if="isTv" class="song-name__text" :class="{ 'is-scroll': titleScroll }">{{ songTitle }}</span>
        <template v-else>{{ songTitle }}</template>
      </span>
      <!-- 点歌机：上一首 / 下一首 / 歌单 -->
      <span class="queue-controls">
        <t-button variant="text" shape="square" :disabled="!hasPrev" title="上一首" @click="playPrev">
          <template #icon><t-icon name="previous" /></template>
        </t-button>
        <t-button
          variant="text"
          shape="square"
          :disabled="!queueStore.queue.length"
          title="歌单"
          @click="toggleQueuePanel"
        >
          <template #icon><t-icon name="view-list" /></template>
        </t-button>
        <t-button variant="text" shape="square" :disabled="!hasNext" title="下一首" @click="playNext">
          <template #icon><t-icon name="next" /></template>
        </t-button>
        <t-button variant="text" shape="square" :title="playModeLabel" @click="cyclePlayMode">
          <template #icon><t-icon :name="playModeIcon" /></template>
        </t-button>
      </span>
      <span class="spacer" />
      <!-- 播放位置：本地（浏览器出声）/ 服务器（服务器声卡，点歌机场景）。视频源由 mpv 直接播放，无需切换 -->
      <t-radio-group
        v-if="!isVideoSong"
        v-model="playLocation"
        variant="default-filled"
        size="small"
        @change="onPlayLocationChange"
      >
        <t-radio-button value="local">{{ t('pages.ktv.playLocationLocal') }}</t-radio-button>
        <t-radio-button value="server">{{ t('pages.ktv.playLocationServer') }}</t-radio-button>
      </t-radio-group>
      <span class="spacer" />
      <!-- 人声/伴奏切换（音轨开关式：切换保留播放进度，不重头）。
           视频源（KTV mp4）改走容器内多音轨：伴音/原声切换 + 内嵌歌词字幕开关 -->
      <template v-if="isVideoSong">
        <span class="shift-control">
          <t-button variant="outline" size="small" @click="cycleMpvAudio">
            <template #icon><t-icon name="music" /></template>
            {{ mpvAudioLabel }}
          </t-button>
        </span>
        <span class="shift-control">
          <t-button variant="outline" size="small" :theme="mpvSubOn ? 'success' : 'default'" @click="toggleMpvSub">
            <template #icon><t-icon :name="mpvSubOn ? 'text' : 'text-recognition'" /></template>
            {{ mpvSubOn ? t('pages.ktv.subtitleOn') : t('pages.ktv.subtitleOff') }}
          </t-button>
        </span>
      </template>
      <t-radio-group v-else v-model="trackMode" variant="default-filled" size="small" @change="onTrackModeChange">
        <t-radio-button value="instrumental">伴奏</t-radio-button>
        <t-radio-button value="vocals">原声</t-radio-button>
        <t-radio-button value="original">原曲</t-radio-button>
      </t-radio-group>
      <span class="spacer" />
      <!-- 变调/变速基于 stems 分离产物，视频源不适用（mpv 直出原文件） -->
      <template v-if="!isVideoSong">
        <span class="shift-control">
          变调
          <t-select v-model="keyOffset" class="shift-select" :options="keyOptions" size="small" :disabled="shifting" />
        </span>
        <span class="shift-control">
          变速
          <t-select v-model="tempo" class="shift-select" :options="tempoOptions" size="small" :disabled="shifting" />
        </span>
        <span v-if="shifting" class="shift-loading">变调变速生成中…</span>
      </template>
      <!-- 麦克风监听（实时音准比对） -->
      <t-tooltip :content="micTip" placement="top">
        <t-button variant="outline" size="small" :theme="micOn ? 'success' : 'default'" @click="toggleMic">
          <template #icon><t-icon :name="micOn ? 'microphone-1' : 'microphone'" /></template>
        </t-button>
      </t-tooltip>
      <span v-if="micOn" class="mic-status" :class="`mic-status--${micResult}`">
        {{ micResultLabel }}
      </span>
      <audio
        ref="audioRef"
        :src="audioSrc"
        controls
        autoplay
        :style="{ visibility: playLocation === 'server' ? 'hidden' : 'visible' }"
        @timeupdate="onTimeUpdate"
        @ended="onEnded"
        @loadedmetadata="onLoadedMeta"
      />
    </div>

    <!-- 歌单面板（点歌机）：顺序展示、点击切歌、删除/调整优先级 -->
    <div v-if="showQueuePanel" class="queue-panel">
      <div class="queue-panel__header">
        <span>{{ t('pages.ktv.queue') }} ({{ queueStore.queue.length }})</span>
        <span class="queue-panel__actions">
          <t-button variant="text" size="small" @click="clearQueue">{{ t('pages.ktv.clearQueue') }}</t-button>
          <t-button variant="text" size="small" @click="showQueuePanel = false">✕</t-button>
        </span>
      </div>
      <div v-if="!queueStore.queue.length" class="queue-panel__empty">{{ t('pages.ktv.noQueue') }}</div>
      <div v-else class="queue-panel__list">
        <div
          v-for="(song, qIdx) in queueStore.queue"
          :key="song.hash"
          class="queue-item"
          :class="{ 'is-active': song.hash === queueStore.currentHash }"
          @click="playFromQueue(song.hash)"
        >
          <span class="queue-item__idx">{{ qIdx + 1 }}</span>
          <span class="queue-item__title">{{ song.title || song.hash }}</span>
          <span v-if="song.artist" class="queue-item__artist">{{ song.artist }}</span>
          <span class="queue-item__ops" @click.stop>
            <t-button variant="text" size="small" :disabled="qIdx === 0" title="置顶" @click="moveTop(song.hash)">
              ⤒
            </t-button>
            <t-button variant="text" size="small" :disabled="qIdx === 0" title="上移" @click="moveUp(song.hash)">
              ↑
            </t-button>
            <t-button
              variant="text"
              size="small"
              :disabled="qIdx === queueStore.queue.length - 1"
              title="下移"
              @click="moveDown(song.hash)"
            >
              ↓
            </t-button>
            <t-button variant="text" size="small" theme="danger" title="删除" @click="removeFromQueue(song.hash)">
              ✕
            </t-button>
          </span>
        </div>
      </div>
    </div>

    <!-- 歌词区 -->
    <div ref="lyricsRef" class="lyrics-area" @click="togglePlay">
      <div class="lyrics-scroll">
        <div
          v-for="(seg, idx) in lyricSegments"
          :key="idx"
          class="lyric-line"
          :class="{ active: idx === activeIdx, past: isPastSegment(idx) }"
        >
          <template v-if="seg.words.length > 1">
            <span
              v-for="(word, widx) in seg.words"
              :key="widx"
              class="lyric-word"
              :class="{ 'word-active': idx === activeIdx && isActiveWord(word) }"
            >
              <ruby v-if="word.reading" class="lyric-ruby">
                <span class="lyric-word__text">{{ word.word }}</span>
                <rp>(</rp><rt>{{ word.reading }}</rt
                ><rp>)</rp>
              </ruby>
              <template v-else>{{ word.word }}&nbsp;</template>
              <span v-if="noteNameOf(word.pitch)" class="lyric-pitch">{{ noteNameOf(word.pitch) }}</span>
            </span>
          </template>
          <template v-else>
            <span class="lyric-plain" :class="{ 'is-fill': idx === activeIdx && !seg.words.length }">{{
              seg.text
            }}</span>
          </template>
        </div>
        <div v-if="!lyricSegments.length" class="lyrics-empty">{{ emptyHint }}</div>
      </div>
    </div>

    <!-- TV 模式遥控控制条：桌面 header 控件未接入焦点体系，TV 下用这排可聚焦按钮
         承载返回/播放/切歌/音轨切换（遥控左右/上下可达，OK 确认执行） -->
    <div v-if="isTv" class="player-tv-bar">
      <div v-focusable="{ id: 'tv-back' }" class="tv-bar-btn" @click="goBack">
        <rollback-icon />
      </div>
      <div v-focusable="{ id: 'tv-rwd' }" class="tv-bar-btn" title="快退 10s" @click="seekBy(-10)">
        <t-icon name="chevron-left-double" />
      </div>
      <div v-focusable="{ id: 'tv-prev' }" class="tv-bar-btn" :class="{ 'is-disabled': !hasPrev }" @click="playPrev">
        <t-icon name="previous" />
      </div>
      <div v-focusable="{ id: 'tv-play' }" class="tv-bar-btn is-primary" @click="togglePlay">
        <t-icon :name="playing ? 'pause' : 'play'" />
      </div>
      <div v-focusable="{ id: 'tv-next' }" class="tv-bar-btn" :class="{ 'is-disabled': !hasNext }" @click="playNext">
        <t-icon name="next" />
      </div>
      <div v-focusable="{ id: 'tv-fwd' }" class="tv-bar-btn" title="快进 10s" @click="seekBy(10)">
        <t-icon name="chevron-right-double" />
      </div>
      <div
        v-focusable="{ id: 'tv-track' }"
        class="tv-bar-btn"
        @click="isVideoSong ? cycleMpvAudio() : cycleTrackMode()"
      >
        <t-icon name="music" />
        <span>{{ isVideoSong ? mpvAudioLabel : trackModeLabel }}</span>
      </div>
      <!-- 视频源：内嵌歌词字幕开关（mpv sid） -->
      <div v-if="isVideoSong" v-focusable="{ id: 'tv-sub' }" class="tv-bar-btn" @click="toggleMpvSub">
        <t-icon :name="mpvSubOn ? 'text' : 'text-recognition'" />
        <span>{{ mpvSubOn ? t('pages.ktv.subtitleOn') : t('pages.ktv.subtitleOff') }}</span>
      </div>
      <div v-focusable="{ id: 'tv-mode' }" class="tv-bar-btn" @click="cyclePlayMode">
        <t-icon :name="playModeIcon" />
        <span>{{ playModeLabel }}</span>
      </div>
      <!-- 变调/变速步进（与桌面 t-select 共用 keyOffset/tempo，watch 自动生效）；视频源不适用 -->
      <template v-if="!isVideoSong">
        <div class="tv-bar-group">
          <span class="tv-bar-group__label">{{ t('pages.ktv.shiftKey') }}</span>
          <div
            v-focusable="{ id: 'tv-key-minus' }"
            class="tv-bar-btn tv-bar-btn--step"
            :class="{ 'is-disabled': shifting }"
            @click="stepKeyOffset(-1)"
          >
            −
          </div>
          <span class="tv-bar-group__value">{{ keyOffsetLabel }}</span>
          <div
            v-focusable="{ id: 'tv-key-plus' }"
            class="tv-bar-btn tv-bar-btn--step"
            :class="{ 'is-disabled': shifting }"
            @click="stepKeyOffset(1)"
          >
            +
          </div>
        </div>
        <div class="tv-bar-group">
          <span class="tv-bar-group__label">{{ t('pages.ktv.shiftTempo') }}</span>
          <div v-focusable="{ id: 'tv-tempo-minus' }" class="tv-bar-btn tv-bar-btn--step" @click="stepTempo(-0.1)">
            −
          </div>
          <span class="tv-bar-group__value">{{ tempoLabel }}</span>
          <div v-focusable="{ id: 'tv-tempo-plus' }" class="tv-bar-btn tv-bar-btn--step" @click="stepTempo(0.1)">+</div>
        </div>
      </template>
      <div v-focusable="{ id: 'tv-queue' }" class="tv-bar-btn" @click="toggleQueuePanel">
        <t-icon name="view-list" />
      </div>
      <!-- 播放位置切换（本地 ⇄ 服务器声卡）；视频源由 mpv 直接在本机出声，无需切换 -->
      <div v-if="!isVideoSong" v-focusable="{ id: 'tv-location' }" class="tv-bar-btn" @click="cyclePlayLocation">
        <t-icon :name="playLocation === 'server' ? 'server' : 'desktop'" />
        <span>{{
          playLocation === 'server' ? t('pages.ktv.playLocationServer') : t('pages.ktv.playLocationLocal')
        }}</span>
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

import { fetchKtvLyrics, fetchKtvSong, ktvShift } from '@/api/ktv';
import { serverPlayerPlay, serverPlayerStatus, serverPlayerStop, serverPlayerToggle } from '@/api/serverPlayer';
import { t } from '@/locales';
import { isTvMode } from '@/router';
import { useMusicPlayerStore } from '@/store';
import { getKtvQueueStore } from '@/store/modules/ktvQueue';
import { bridge } from '@/utils/bridge';
import { MicPitch } from '@/utils/micPitch';

const route = useRoute();
const router = useRouter();
const queueStore = getKtvQueueStore();
const musicPlayer = useMusicPlayerStore();

/** 播放位置：本地（浏览器 audio）/ 服务器（服务器声卡，KTV 点歌机场景） */
const playLocation = ref<'local' | 'server'>('local');
/** 服务器播放状态轮询定时器 */
let statusTimer: ReturnType<typeof setInterval> | null = null;
/** 服务器当前播放曲（状态回显，用于轮询刷新本地 playing 显示） */
const serverCurrent = ref<{ id: string; name: string; singer: string } | null>(null);

/** TV 模式（?mode=tv）：页面共用桌面组件，需放大字号并提供遥控可达的控制条 */
const isTv = isTvMode();

const hash = computed(() => String(route.query.hash ?? ''));
const directUrl = computed(() => String(route.query.url ?? ''));
const songTitle = ref(String(route.query.title ?? 'KTV'));

/** TV 模式歌名溢出滚动：歌名容器 ref + 是否溢出标记（超长时内层 .song-name__text 启动 marquee） */
const titleEl = ref<HTMLElement | null>(null);
const titleScroll = ref(false);

const measureTitleOverflow = (): void => {
  const el = titleEl.value;
  if (!el) return;
  const dist = el.scrollWidth - el.clientWidth;
  titleScroll.value = dist > 4;
  if (titleScroll.value) {
    // 滚动距离 = 文本超出宽度 + 末尾呼吸间隔，交给 marquee keyframes 使用
    el.style.setProperty('--title-dist', `${dist + 24}px`);
  }
};

const onResize = (): void => measureTitleOverflow();

/** 歌单面板展开状态 */
const showQueuePanel = ref(false);

const audioRef = ref<HTMLAudioElement | null>(null);
const lyricsRef = ref<HTMLElement | null>(null);

const currentTime = ref(0);
const playing = ref(true);
const segments = ref<
  Array<{
    text: string;
    start: number;
    end: number;
    words: Array<{ word: string; start: number; end: number; reading?: string | null; pitch?: number | null }>;
  }>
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
const noStems = ref(false);

// ─── 视频源（KTV mp4）：容器内有视频轨 → 走 mpv 外置播放器 ─────────────────────
// 纯音频沿用原有 <audio> + stems 分离/变调变速流程；视频源直出原文件，
// 伴音/原声切换 = mpv aid 循环，内嵌歌词字幕开关 = mpv sid。
/** 当前是否视频源（hasVideo 优先，扫描未更新时按扩展名兜底） */
const isVideoSong = ref(false);
/** mpv track-list（当前文件轨道；音频轨用于伴音/原声切换） */
const mpvTracks = ref<
  Array<{ id: number; type: 'audio' | 'video' | 'sub'; lang?: string; title?: string; selected: boolean }>
>([]);
/** 内嵌字幕是否开启（sid） */
const mpvSubOn = ref(false);
/** mpv 播放进度（状态广播同步，歌词时间轴用） */
const mpvPosition = ref(0);
/** mpv 状态订阅退订函数 */
let mpvStatusUnsub: (() => void) | null = null;
/** 视频源判定兜底扩展名（hasVideo 列缺失/旧扫描数据时） */
const VIDEO_EXT_RE = /\.(?:mp4|mkv|webm|mov|m4v|avi)$/i;

/** 当前选中音频轨的展示名（优先轨道标题——KTV 文件常标注"伴音/原声"） */
const mpvAudioLabel = computed(() => {
  const audios = mpvTracks.value.filter((t) => t.type === 'audio');
  if (!audios.length) return '音轨';
  const cur = audios.find((t) => t.selected) ?? audios[0];
  const label = cur?.title || cur?.lang;
  return label ? `${cur.id}. ${label}` : `${cur.id}. 音轨`;
});

/** 伴音/原声切换：在容器音频轨间循环（mpv aid） */
const cycleMpvAudio = async (): Promise<void> => {
  const audios = mpvTracks.value.filter((t) => t.type === 'audio');
  if (!audios.length) return;
  const curIdx = audios.findIndex((t) => t.selected);
  const next = audios[(curIdx + 1) % audios.length];
  if (!next) return;
  await bridge.mpvControl('setAudioTrack', next.id);
  mpvTracks.value = mpvTracks.value.map((t) => ({ ...t, selected: t.id === next.id }));
};

/** 内嵌歌词字幕开关（mpv sid；无字幕轨时 no-op） */
const toggleMpvSub = async (): Promise<void> => {
  const subs = mpvTracks.value.filter((t) => t.type === 'sub');
  if (!subs.length) return;
  if (mpvSubOn.value) {
    await bridge.mpvControl('setSubtitleTrack', 'no');
    mpvSubOn.value = false;
  } else {
    await bridge.mpvControl('setSubtitleTrack', subs[0].id);
    mpvSubOn.value = true;
  }
};

/** 拉取 mpv track-list 并同步字幕开关状态（起播后/切轨后刷新） */
const refreshMpvTracks = async (): Promise<void> => {
  const tracks = await bridge.mpvControl('getTracks');
  mpvTracks.value = Array.isArray(tracks) ? tracks : [];
  mpvSubOn.value = mpvTracks.value.some((t) => t.type === 'sub' && t.selected);
};

/** 视频源起播：spawn mpv 播放本地文件（画面+多音轨+字幕由 mpv 承担） */
const startMpvPlayback = async (): Promise<void> => {
  if (!songPath.value) return;
  // 停服务器声卡播放（mpv 直接在本机出声）
  stopStatusPolling();
  void serverPlayerStop().catch(() => {});
  playing.value = true;
  const ok = await bridge.mpvControl('play', { url: songPath.value });
  if (!ok) {
    // 非 Electron / mpv 不可用：回退 <audio> 纯音频轨播放（无声画）
    playing.value = false;
    isVideoSong.value = false;
    MessagePlugin.warning('mpv 不可用，已回退音频播放');
    return;
  }
  await refreshMpvTracks();
};

/** 停止 mpv（离开视频源/退出播放页时） */
const stopMpvPlayback = (): void => {
  void bridge.mpvControl('stop');
};

/** 变调/变速生成中（后端需生成变体，耗时数秒~数十秒）：期间禁用变调控件并提示 */
const shifting = ref(false);
/** shift 请求竞态序号：仅接受最新一次请求的结果，过期响应直接丢弃 */
let shiftSeq = 0;
/** keyOffset/tempo 变更防抖定时器（避免连点时堆积多个生成请求） */
let shiftDebounceTimer: ReturnType<typeof setTimeout> | null = null;

// ─── 麦克风监听（实时音准比对） ─────────────────────────────────────────────
const micOn = ref(false);
const micResult = ref<'good' | 'low' | 'high' | 'silence' | 'waiting'>('waiting');
const micPitch = new MicPitch({
  onPitch: (midi) => {
    const refPitch = activeRefPitch.value;
    // 无参考音高（当前词未标注）时仅显示"已拾音"
    if (refPitch == null) {
      micResult.value = 'waiting';
      return;
    }
    const diff = midi - refPitch;
    micResult.value = Math.abs(diff) <= 0.5 ? 'good' : diff > 0 ? 'high' : 'low';
  },
  onSilence: () => {
    micResult.value = 'silence';
  },
  onState: (state) => {
    if (state === 'denied') micResult.value = 'silence';
  },
});

/** 当前活跃词（含参考音高）的参考 midi；无则 null */
const activeRefPitch = computed<number | null>(() => {
  const seg = segments.value.find((s) => currentTime.value >= s.start && currentTime.value < s.end);
  if (!seg) return null;
  const word = seg.words.find((w) => currentTime.value >= w.start && currentTime.value < w.end && w.pitch);
  return word?.pitch != null ? word.pitch : null;
});

const micTip = computed(() => {
  if (!micOn.value) return '开启麦克风（实时音准比对）';
  if (micResult.value === 'good') return '音准良好';
  if (micResult.value === 'high') return '偏高';
  if (micResult.value === 'low') return '偏低';
  if (micResult.value === 'silence') return '未拾到人声（检查麦克风权限/音量）';
  return '等待人声…';
});

const micResultLabel = computed(() => {
  if (micResult.value === 'good') return '音准 ✓';
  if (micResult.value === 'high') return '偏高 ↑';
  if (micResult.value === 'low') return '偏低 ↓';
  if (micResult.value === 'silence') return '未拾音';
  return '…';
});

const toggleMic = (): void => {
  if (micOn.value) {
    micPitch.stop();
    micOn.value = false;
    micResult.value = 'waiting';
    return;
  }
  void micPitch.start().then(() => {
    micOn.value = micPitch.currentState === 'active';
    if (!micOn.value) micResult.value = 'silence';
  });
};

/** 后端 shift 结果（按所选 keyOffset/tempo 的 stems 与 transcript 路径） */
const shiftPaths = ref<{
  vocals: string;
  instrumental: string;
  original: string;
  transcript: string;
} | null>(null);

/** 播放源：直链 > 变体/原曲（shift 结果按轨道取）> 原曲文件；视频源由 mpv 播放，不走 audio */
const audioSrc = computed(() => {
  if (isVideoSong.value) return '';
  if (directUrl.value) return directUrl.value;
  const chosen = shiftPaths.value ? shiftPaths.value[trackMode.value] : '';
  const path = chosen || songPath.value;
  return path ? `${PREFIX_API}/v1/file/stream?path=${encodeURIComponent(path)}` : '';
});

const emptyHint = '暂未加载歌词，点击播放原曲';

onMounted(async () => {
  // 进入 KTV 播放器即停止音乐播放（避免与 KTV 音频叠加）
  musicPlayer.stop();
  // 订阅 mpv 状态：视频源同步进度/播放态；播完（keep-open 停在结尾）触发连播
  mpvStatusUnsub = bridge.onMpvStatus((status: any) => {
    if (!isVideoSong.value) return;
    mpvPosition.value = Number(status?.position ?? 0);
    playing.value = !status?.paused;
    const ended =
      !!status?.running && !!status?.paused && Number(status?.position ?? 0) >= Number(status?.duration ?? 0) - 0.5;
    if (ended) onEnded();
  });
  // 直接 URL 进入播放器时把当前曲注册为队首（列表页"播放"已 play()，这里兜底）
  if (!directUrl.value && hash.value && queueStore.currentHash !== hash.value) {
    queueStore.play(hash.value, { title: String(route.query.title ?? '') });
  }
  if (!directUrl.value) {
    await loadSong();
  } else {
    // 直链模式走原曲
    trackMode.value = 'original';
  }
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('resize', onResize);
  // 初始歌名溢出检测（等首次渲染后测量）
  requestAnimationFrame(() => measureTitleOverflow());
});

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('resize', onResize);
  // 释放麦克风资源
  micPitch.stop();
  // 退订 mpv 状态；视频源正在播放时停止 mpv 释放窗口
  if (mpvStatusUnsub) {
    mpvStatusUnsub();
    mpvStatusUnsub = null;
  }
  if (isVideoSong.value) stopMpvPlayback();
  // 清理服务器播放轮询（停止服务器声卡播放，避免无人控制的持续出声）
  stopStatusPolling();
  void serverPlayerStop().catch(() => {});
});

const onVisibilityChange = () => {
  // 视频源：mpv 独立窗口，不受页面隐藏影响
  if (isVideoSong.value) return;
  if (document.hidden) {
    audioRef.value?.pause();
    playing.value = false;
  }
};

const loadSong = async () => {
  // 切歌：作废进行中的 shift 请求与防抖，避免旧曲响应污染新曲状态
  shiftSeq++;
  if (shiftDebounceTimer) {
    clearTimeout(shiftDebounceTimer);
    shiftDebounceTimer = null;
  }
  shifting.value = false;
  try {
    // 按 hash 直取单曲：避免从首页列表查找（>pageSize 或排序靠后时命中失败）
    const song: any = await fetchKtvSong(hash.value);
    if (!song) {
      MessagePlugin.warning('歌曲未找到');
      return;
    }
    songPath.value = song.path;
    songTitle.value = song.title || songTitle.value;
    requestAnimationFrame(() => measureTitleOverflow());
    // 视频源判定：ffprobe hasVideo 优先，旧扫描数据按扩展名兜底
    isVideoSong.value = !!song.hasVideo || VIDEO_EXT_RE.test(String(song.path ?? ''));
    // 纯音频：确保上一首视频源的 mpv 已停止（混排队列视频→音频切歌）
    if (!isVideoSong.value) stopMpvPlayback();
    // 视频源：直出原文件（mpv），跳过 stems 分析产物/变调变速
    if (isVideoSong.value) {
      mpvTracks.value = [];
      shiftPaths.value = null;
      await loadSavedLyrics(hash.value);
      await startMpvPlayback();
      return;
    }
    noStems.value = Boolean(song.noStems);
    // 未分析或 noStems：无 stems 可用，切到原曲避免 UI 停留在"伴奏"却播放原曲
    if (song.noStems || !song.isAnalyzed) trackMode.value = 'original';
    // 已存 synced 歌词（用户下载/编辑）：优先按 LRC 时间轴滚动显示
    await loadSavedLyrics(hash.value);
    if (!song.noStems && song.isAnalyzed) {
      await applyShift();
    }
  } catch (error) {
    console.error('Failed to load song:', error);
    MessagePlugin.error(`加载失败: ${(error as Error).message}`);
  }
};

/** 拉取 transcript JSON（变体路径由后端按 tempo 缩放生成）并映射为歌词行 */
const loadTranscript = async (transcriptPath: string) => {
  if (!transcriptPath) {
    segments.value = [];
    return;
  }
  try {
    const res = await fetch(`${PREFIX_API}/v1/file/stream?path=${encodeURIComponent(transcriptPath)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    segments.value = Array.isArray(data?.segments)
      ? data.segments.map((seg: any) => ({
          text: String(seg?.text ?? ''),
          start: Number(seg?.start ?? 0),
          end: Number(seg?.end ?? 0),
          words: Array.isArray(seg?.words)
            ? seg.words.map((w: any) => ({
                word: String(w?.word ?? ''),
                start: Number(w?.start ?? 0),
                end: Number(w?.end ?? 0),
                reading: w?.reading != null ? String(w.reading) : undefined,
              }))
            : [],
        }))
      : [];
  } catch (error) {
    console.error('Failed to load transcript:', error);
    segments.value = [];
  }
};

/** 已保存 synced LRC 解析出的歌词行（原始时间，未按 tempo 缩放） */
const savedLrcLines = ref<Array<{ start: number; end: number; text: string }>>([]);

/**
 * 解析 LRC 文本 → 行列表。
 * 忽略 [ar:]/[ti:] 等元数据行；支持一行多个 [mm:ss.xx] 时间戳；end 取下行 start。
 */
const parseLrc = (lrc: string): Array<{ start: number; end: number; text: string }> => {
  const out: Array<{ start: number; text: string }> = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const tags = Array.from(line.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g));
    if (tags.length === 0) continue; // 元数据行（[ti:xx] 等）跳过
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    if (!text) continue;
    for (const m of tags) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const fracRaw = m[3] ?? '';
      const frac = fracRaw ? Number(fracRaw) / 10 ** fracRaw.length : 0;
      out.push({ start: min * 60 + sec + frac, text });
    }
  }
  out.sort((a, b) => a.start - b.start);
  return out.map((l, i, arr) => ({
    ...l,
    end: i + 1 < arr.length ? arr[i + 1].start : l.start + 4,
  }));
};

/** 加载已保存歌词（synced LRC 命中则用歌词时间轴滚动；直链模式无本地歌词） */
const loadSavedLyrics = async (hashForLyrics: string) => {
  if (!hashForLyrics || directUrl.value) {
    savedLrcLines.value = [];
    return;
  }
  try {
    const resp: any = await fetchKtvLyrics(hashForLyrics);
    const synced = typeof resp?.synced === 'string' ? resp.synced : '';
    savedLrcLines.value = synced.trim() ? parseLrc(synced) : [];
  } catch {
    savedLrcLines.value = [];
  }
};

/** 歌词显示源：已保存 synced LRC > transcript 词级 segments */
interface LyricWord {
  word: string;
  start: number;
  end: number;
  reading?: string | null;
  pitch?: number | null;
}
interface LyricSegment {
  text: string;
  start: number;
  end: number;
  words: LyricWord[];
}

const lyricSegments = computed<LyricSegment[]>(() => {
  // 变速走 <audio>.playbackRate 直调：播放文件仍是 tempo=1 的变调产物，
  // audio.currentTime 与歌词行时间同处"文件时间轴"（速率只加快推进），
  // 因此 LRC/transcript 行时间都无需缩放。
  if (savedLrcLines.value.length) {
    return savedLrcLines.value.map((l) => ({
      text: l.text,
      start: l.start,
      end: l.end,
      words: [],
    }));
  }
  return segments.value;
});

/** 词级时间轴高亮：词在 [start, end) 内视为"正在唱"（仅在当前激活行内生效） */
const isActiveWord = (word: LyricWord): boolean => currentTime.value >= word.start && currentTime.value < word.end;

/** 参考音高 midi → 音符名（如 69 → C4），用于词级高亮旁显示 */
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteNameOf = (midi?: number | null): string => {
  if (midi == null || !Number.isFinite(midi) || midi <= 0) return '';
  const m = Math.round(midi);
  return `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
};

/** 调 shift 接口：确保 keyOffset 变调变体存在并更新播放源与歌词（hash 可指定以支持切歌） */
const applyShift = async (hashForShift?: string) => {
  const targetHash = hashForShift || hash.value;
  if (!targetHash || noStems.value) return;
  const seq = ++shiftSeq;
  shifting.value = true;
  try {
    // 变速走 <audio>.playbackRate 直调（实时、不重新编码）；shift 只负责变调（tempo 固定 1.0）
    const result: any = await ktvShift({ hash: targetHash, keyOffset: keyOffset.value, tempo: 1 });
    // 竞态保护：期间又发生新请求/切歌 → 丢弃过期响应，避免"生效的设置与当前不一致"
    if (seq !== shiftSeq) return;
    shiftPaths.value = {
      vocals: result?.vocals ?? '',
      instrumental: result?.instrumental ?? '',
      original: result?.original ?? '',
      transcript: result?.transcript ?? '',
    };
    await loadTranscript(result?.transcript ?? '');
    // shift 后重读已存 synced 歌词：命中则用其时间轴滚动（优先于 transcript）
    if (targetHash) await loadSavedLyrics(targetHash);
  } catch (error) {
    if (seq !== shiftSeq) return;
    console.error('Failed to apply shift:', error);
    // 后端未分析/生成失败 → 回退原曲（保留原速歌词）
    shiftPaths.value = null;
    if (songPath.value) {
      segments.value = [];
    }
    MessagePlugin.error(`变调变速不可用: ${(error as Error).message}`);
  } finally {
    // 仅最新一次请求负责收尾 loading（过期请求的 finally 不干扰当前状态）
    if (seq === shiftSeq) shifting.value = false;
  }
};

/** 把当前 tempo 应用到播放速率（变速直调，无需后端重编码） */
const applyTempoRate = (): void => {
  const audio = audioRef.value;
  if (audio) {
    try {
      // Chromium 的 preservesPitch：变速时保持音高（与 rubberband tempo 语义一致），
      // 变调仍由 keyOffset 生成的变体文件承担，两者互不干扰
      (audio as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
      audio.playbackRate = tempo.value > 0 ? tempo.value : 1;
    } catch {
      /* 极少数不支持 playbackRate/preservesPitch 的环境忽略 */
    }
  }
};

/** 变调（keyOffset）变化 → 防抖后重新生成变调变体；变速（tempo）只调播放速率，不发请求 */
watch(
  () => keyOffset.value,
  () => {
    if (!hash.value || directUrl.value) return;
    if (shiftDebounceTimer) clearTimeout(shiftDebounceTimer);
    // 300ms 防抖：连点/滚轮快速切换时合并为一次生成请求
    shiftDebounceTimer = setTimeout(() => {
      shiftDebounceTimer = null;
      void applyShift();
    }, 300);
  },
);

watch(
  () => tempo.value,
  () => {
    applyTempoRate();
    // 变速不改动音轨文件与时间轴（transcript/LRC 时间轴仍与 currentTime 对齐），仅更新速率
    if (shiftDebounceTimer) clearTimeout(shiftDebounceTimer);
  },
);

/** 换源后保持播放状态（本地 audio 续播；服务器模式则把新路径重推给服务器声卡） */
watch(audioSrc, async () => {
  if (!audioSrc.value) return;
  if (playLocation.value === 'server') {
    // 变调变速产物路径变化：重推服务器（shift 完成后自动切换到新变体）
    if (hash.value && currentPlayPath.value) {
      void serverPlayCurrent();
    }
    return;
  }
  const audio = audioRef.value;
  if (audio) {
    try {
      if (playing.value && !audio.paused) return;
      if (playing.value) await audio.play();
    } catch {
      /* autoplay 策略限制时忽略，等待用户点击 */
    }
  }
});

/**
 * 音轨开关式切换：换轨不重头播。
 * trackMode 变更（radio @change）时记录旧音轨进度；新音轨 loadedmetadata
 * 后 seek 回该进度再续播 —— 类似点歌机"开关原声/伴奏"，保留当前播放位置。
 */
const pendingSeek = ref<number>(-1);

const onTrackModeChange = (): void => {
  const audio = audioRef.value;
  // v-model 已更新 trackMode，audio 尚在播放旧音轨（src 变更在下一 tick）：
  // 此刻读取的 currentTime 即旧音轨进度，作为新音轨续播起点
  if (audio && audio.currentTime > 0 && audio.duration > 0) {
    pendingSeek.value = audio.currentTime;
  } else {
    pendingSeek.value = -1;
  }
};

const onLoadedMeta = (): void => {
  const audio = audioRef.value;
  if (!audio) return;
  // 每次换源/切歌后重新应用变速速率（同元素换 src 会重置 playbackRate 为 1）
  applyTempoRate();
  if (pendingSeek.value >= 0 && audio.duration > 0 && pendingSeek.value < audio.duration) {
    try {
      audio.currentTime = pendingSeek.value;
    } catch {
      /* seek 失败忽略（新音轨时长较短等极端情况） */
    }
  }
  pendingSeek.value = -1;
  if (playing.value && audio.paused) {
    void audio.play().catch(() => {});
  }
};

const onTimeUpdate = (e: Event) => {
  currentTime.value = (e.target as HTMLAudioElement).currentTime;
};

const onEnded = () => {
  playing.value = false;
  // 按播放模式连播（直链模式/无队列则停在结尾）：
  // single → 单曲循环：seek 0 重播当前；shuffle/order → 取下一首（无则停）
  if (!directUrl.value && queueStore.queue.length) {
    advanceToNext(true);
  }
};

/** 当前应播放的本地文件路径（原曲或变调变体；audioSrc 用的也是这条路径的 HTTP 流） */
const currentPlayPath = computed<string>(() => {
  if (directUrl.value) return '';
  const chosen = shiftPaths.value ? shiftPaths.value[trackMode.value] : '';
  return chosen || songPath.value;
});

/** 推送到服务器播放（KTV 本地文件，path 直传服务器 ffmpeg） */
const serverPlayCurrent = async (): Promise<void> => {
  if (!hash.value) return;
  const path = currentPlayPath.value;
  if (!path) return;
  const entry = queueStore.queue.find((s) => s.hash === hash.value);
  try {
    await serverPlayerPlay({
      source: 'ktv',
      id: hash.value,
      name: songTitle.value || entry?.title || '',
      singer: entry?.artist ?? '',
      path,
    });
    playing.value = true;
    serverCurrent.value = { id: hash.value, name: songTitle.value, singer: entry?.artist ?? '' };
  } catch (error) {
    playing.value = false;
    MessagePlugin.error(`服务器播放失败: ${(error as Error).message}`);
  }
};

/** 服务器播放状态轮询：同步服务器声卡播放状态到播放键 UI */
const startStatusPolling = (): void => {
  stopStatusPolling();
  statusTimer = setInterval(async () => {
    try {
      const resp: any = await serverPlayerStatus();
      const data = resp as { playing?: boolean; current?: { id: string } | null };
      if (data?.current?.id && data.current.id === hash.value) {
        playing.value = Boolean(data.playing);
      }
    } catch {
      /* 轮询失败忽略（服务器可能未就绪） */
    }
  }, 2000);
};

const stopStatusPolling = (): void => {
  if (statusTimer) {
    clearInterval(statusTimer);
    statusTimer = null;
  }
};

/** 切换播放位置：本地 ⇄ 服务器（服务器模式暂停/停止由服务器侧接口控制） */
const onPlayLocationChange = (): void => {
  if (playLocation.value === 'server') {
    // 切到服务器：停止本地 audio（避免双路出声），把当前曲推给服务器
    audioRef.value?.pause();
    if (directUrl.value) {
      MessagePlugin.warning('直链模式不支持服务器播放，请从点歌列表进入');
      playLocation.value = 'local';
      return;
    }
    if (hash.value) void serverPlayCurrent();
    startStatusPolling();
  } else {
    // 切回本地：停服务器播放，恢复本地 audio（src 仍指向原曲/变体）
    void serverPlayerStop().catch(() => {});
    stopStatusPolling();
    if (playing.value) {
      void audioRef.value?.play().catch(() => {});
    }
  }
};

const togglePlay = () => {
  // 视频源：mpv 切换播放/暂停
  if (isVideoSong.value) {
    void bridge
      .mpvControl('togglePlay')
      .then(() => {
        playing.value = !playing.value;
      })
      .catch(() => {});
    return;
  }
  if (playLocation.value === 'server') {
    void serverPlayerToggle()
      .then(() => {
        playing.value = !playing.value;
      })
      .catch(() => {});
    return;
  }
  if (!audioRef.value) return;
  if (playing.value) {
    audioRef.value.pause();
  } else {
    void audioRef.value.play();
  }
  playing.value = !playing.value;
};

/** 快退/快进：按当前曲时长夹取目标时间并 seek（KTV 播放在同一文件内跳转） */
const seekBy = (delta: number): void => {
  // 视频源：mpv seek（进度来自状态广播）
  if (isVideoSong.value) {
    const target = Math.max(0, mpvPosition.value + delta);
    void bridge.mpvControl('seek', target);
    currentTime.value = target;
    return;
  }
  const audio = audioRef.value;
  if (!audio) return;
  const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
  const target = Math.max(0, Math.min(duration || Number.MAX_SAFE_INTEGER, audio.currentTime + delta));
  try {
    audio.currentTime = target;
  } catch {
    /* seek 失败忽略 */
  }
  // currentTime 变化驱动行状态同步：暂停态 seek 由 watch(currentTime) → lyricTick 兜底
  currentTime.value = target;
};

// ─── 歌词驱动：rAF 直读 audio.currentTime ──────────────────────────────
// 之前用 @timeupdate（≈250ms 粒度）驱动行切换/滚动/擦色，导致：
//  1) 行切换滞后、跨行瞬间才跳 → 表现为"上一行唱完不切、跳到下一行中间才开始滚"；
//  2) 擦色进度按 currentTime.value 采样，粒度粗、与歌声节奏不同步；
//  3) 每 250ms 都做一次平滑滚动，行切换的滚动反而被稀释/抢跑。
// 现在改为：单条 rAF 循环直读 audio.currentTime，负责
//   a) 行激活（含 lead 提前 0.15s / linger 保留 0.5s / 长间歇空窗，参考 nightingale 语义）；
//   b) 仅当激活行变化时触发一次平滑滚动；
//   c) 逐帧擦色（.is-fill --fill 百分比直写 DOM，不经 Vue 渲染）。
const LYRICS_LEAD = 0.15; // 下一行快开始时提前点亮（singer 起唱前 0.15s）
const SEGMENT_LINGER = 0.5; // 行唱完后仍保留展示一小段时间
const GAP_THRESHOLD_SEC = 3.5; // 行间超过此间隔视为长间歇（间歇中不激活任何行）

/**
 * 估算一行歌词"人声演唱完成点"所需秒数。
 * 背景：LRC 行只有 start 无词级时间，行 end 被 parseLrc 定为"下一行 start"——
 * 若两句之间夹着很长的伴奏（无人声），该行 end 会被拉到伴奏末尾，导致：
 *  1) 擦色按整行跨度慢慢刷，看起来"伴奏也被算进歌词"；
 *  2) 行迟迟不切/不进入长间歇空窗。
 * 这里按文本量粗估人声时长（中文一字约 0.45s、英文一词约 0.35s + 句尾停顿），
 * 无词级行的"演唱完成点"取 min(文件 end, start + 估算)，伴奏段则视为已唱完。
 */
const estimateVocalSec = (text: string): number => {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const sec = cjk * 0.45 + Math.max(0, words - cjk) * 0.35 + 0.8;
  return Math.min(12, Math.max(1.2, sec));
};

/** 行的有效"演唱完成点"：词级行用文件真实 end；整行（无词级）按文本量收拢 */
const vocalEndOf = (seg: LyricSegment): number => {
  if (seg.words.length > 1) return seg.end;
  return Math.min(seg.end, seg.start + estimateVocalSec(seg.text));
};

/** 当前播放时间：rAF 直读 audio（暂停/切歌等 audio 缺省时回退 currentTime）；视频源读 mpv 状态 */
const nowTime = (): number =>
  isVideoSong.value ? mpvPosition.value : (audioRef.value?.currentTime ?? currentTime.value);

/** 当前应激活的歌词行 idx（-1 = 无激活：前奏/长间歇/播完） */
const activeIdx = ref(-1);

/** 依据 lead/linger 语义找激活行（顺序扫描，行数有限，O(n) 足够） */
const findActiveIdx = (time: number): number => {
  const ls = lyricSegments.value;
  if (!ls.length) return -1;
  if (time < ls[0].start - LYRICS_LEAD) return -1; // 前奏：尚未开始
  for (let i = 0; i < ls.length; i++) {
    const seg = ls[i];
    const next = ls[i + 1];
    const vocalEnd = vocalEndOf(seg);
    if (time >= vocalEnd + SEGMENT_LINGER) {
      // 本行人声已唱完超过 linger：若与下一行间隔很短且下一行还没进入 lead，
      // 保留本行显示（桥接短间歇，避免屏幕突然空窗）；长伴奏（间隔大）则跳过，
      // 落到下一轮：下一行未进入 lead 时即视为"长间歇空窗"（返回 -1）。
      if (next && next.start - vocalEnd < GAP_THRESHOLD_SEC && time < next.start - LYRICS_LEAD) {
        return i;
      }
      continue;
    }
    // 本行演唱窗口内（含 linger）：下一行已进入 lead 则切下一行，否则留在本行
    if (next && time >= next.start - LYRICS_LEAD) {
      // 无缝衔接（next.start ≤ vocalEnd）且已到切点：归下一行，交给下一轮判断
      if (time >= vocalEnd) continue;
      return i + 1;
    }
    return i;
  }
  return ls.length - 1; // 越过最后一行（音频可能仍有尾部）：保留最后一行展示
};

/** 行是否已唱过（用于 past 暗淡样式）：严格早于当前激活行，或在空窗期确实已唱完 */
const isPastSegment = (idx: number): boolean => {
  const seg = lyricSegments.value[idx];
  if (!seg) return false;
  if (activeIdx.value >= 0) return idx < activeIdx.value;
  return currentTime.value >= vocalEndOf(seg) + SEGMENT_LINGER;
};

/** 活跃行变化 → 滚动到可视区中央（仅换行触发一次，不做逐帧滚动） */
watch(activeIdx, () => {
  requestAnimationFrame(() => {
    const container = lyricsRef.value;
    if (!container || activeIdx.value < 0) return;
    const activeEl = container.querySelector('.lyric-line.active');
    activeEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
});

/** 单帧歌词更新：直读 audio 时间 → 激活行 + 擦色 --fill */
let lyricRaf = 0;
const lyricTick = (): void => {
  const t = nowTime();
  const idx = findActiveIdx(t);
  if (idx !== activeIdx.value) {
    activeIdx.value = idx; // 仅换行时更新 ref（模板 active/past 类随之变化）
  }
  // 逐行擦色（无词级时间轴的整行歌词）：直写当前激活行的 --fill 百分比。
  // 分母用 vocalEndOf（文本量估算的人声演唱窗口），避免句间长伴奏把擦色拖慢
  if (idx >= 0) {
    const seg = lyricSegments.value[idx];
    if (seg && seg.words.length === 0) {
      const vocalEnd = vocalEndOf(seg);
      if (vocalEnd > seg.start) {
        const container = lyricsRef.value;
        const fillEl = container?.querySelector<HTMLElement>('.lyric-line.active .lyric-plain.is-fill');
        if (fillEl) {
          const pct = Math.min(100, Math.max(0, ((t - seg.start) / (vocalEnd - seg.start)) * 100));
          fillEl.style.setProperty('--fill', `${pct.toFixed(2)}%`);
        }
      }
    }
  }
  if (playing.value) {
    lyricRaf = requestAnimationFrame(lyricTick);
  } else {
    lyricRaf = 0;
  }
};

/** 播放状态驱动 rAF；歌词数据变化（切歌/加载 LRC）时立即同步一次 */
watch(playing, (v) => {
  if (v && !lyricRaf) {
    lyricRaf = requestAnimationFrame(lyricTick);
  } else if (!v && lyricRaf) {
    cancelAnimationFrame(lyricRaf);
    lyricRaf = 0;
    lyricTick(); // 暂停时同步一次（seek 后行状态即时正确）
  }
});
watch(lyricSegments, () => {
  activeIdx.value = -1;
  if (!lyricRaf) lyricTick();
});
// 暂停态 seek（拖动进度条）：rAF 已停、playing 未变 → 由 timeupdate 更新的
// currentTime 驱动一次行状态同步，保证拖动后歌词行落在正确位置
watch(currentTime, () => {
  if (!playing.value && !lyricRaf) lyricTick();
});
onBeforeUnmount(() => {
  if (lyricRaf) cancelAnimationFrame(lyricRaf);
  lyricRaf = 0;
});

const goBack = () => router.back();

// ─── TV 控制条：音轨循环切换与显示 ────────────────────────────────────
const TRACK_LABELS: Record<string, string> = {
  instrumental: '伴奏',
  vocals: '原声',
  original: '原曲',
};
const trackModeLabel = computed(() => TRACK_LABELS[trackMode.value] ?? trackMode.value);

/** 遥控循环切轨：伴奏 → 原声 → 原曲（切换保留播放进度，语义同桌面 radio @change） */
const cycleTrackMode = (): void => {
  const order = ['instrumental', 'vocals', 'original'] as const;
  const cur = order.indexOf(trackMode.value as (typeof order)[number]);
  trackMode.value = order[(cur + 1) % order.length];
  onTrackModeChange();
};

// ─── 播放模式：顺序 / 单曲循环 / 随机（store 驱动，桌面 header 与 TV 控制条共用）────
const PLAY_MODE_KEYS: Record<string, string> = {
  order: 'pages.ktv.playModeOrder',
  single: 'pages.ktv.playModeSingle',
  shuffle: 'pages.ktv.playModeShuffle',
};

const playModeLabel = computed(() => t(PLAY_MODE_KEYS[queueStore.playMode] ?? PLAY_MODE_KEYS.order));

const playModeIcon = computed(() => {
  if (queueStore.playMode === 'single') return 'refresh';
  if (queueStore.playMode === 'shuffle') return 'swap';
  return 'order';
});

const cyclePlayMode = (): void => {
  queueStore.cyclePlayMode();
};

/** 遥控循环切换播放位置：本地 ⇄ 服务器声卡（复用 onPlayLocationChange 切换语义） */
const cyclePlayLocation = (): void => {
  playLocation.value = playLocation.value === 'server' ? 'local' : 'server';
  onPlayLocationChange();
};

// ─── TV 控制条：变速/变调步进（复用 keyOffset/tempo 的 watch 链路，桌面 t-select 等价操作）───
const keyOffsetLabel = computed(() => {
  const v = keyOffset.value;
  return v === 0 ? '0' : `${v > 0 ? '+' : ''}${v}`;
});
const tempoLabel = computed(() => `${tempo.value.toFixed(1)}x`);

/** 变调步进（±1 半音，范围 [-5,5]）：仅改 ref，防抖 watch 自动触发 shift 生成 */
const stepKeyOffset = (delta: number): void => {
  if (shifting.value) return;
  const next = Math.min(5, Math.max(-5, keyOffset.value + delta));
  if (next !== keyOffset.value) keyOffset.value = next;
};

/** 变速步进（±0.1，范围 [0.8,1.3]）：仅改 ref，watch 自动调 playbackRate */
const stepTempo = (delta: number): void => {
  const next = Math.min(1.3, Math.max(0.8, Math.round((tempo.value + delta) * 10) / 10));
  if (next !== tempo.value) tempo.value = next;
};

// ─── 点歌机：队列切歌/管理 ─────────────────────────────────────────────
const queueIndex = computed(() => queueStore.queue.findIndex((s) => s.hash === queueStore.currentHash));
const hasPrev = computed(() => queueIndex.value > 0);
/** 手动"下一首"是否可用：随机模式队列 >1 即始终可切；顺序/单曲循环看队列位置 */
const hasNext = computed(() =>
  queueStore.playMode === 'shuffle'
    ? queueStore.queue.length > 1
    : queueIndex.value >= 0 && queueIndex.value < queueStore.queue.length - 1,
);

/** 点歌机/音乐播放器统一切歌入口：
 * - single 单曲循环 → 仅自动结束重播当前曲（seek 0）；手动下一首仍顺序切；
 * - shuffle 随机 → 队列内随机取一首（无候选则停）；
 * - order 顺序 → 顺序下一首（无则停）。
 */
const advanceToNext = (autoAfterEnd = false): void => {
  const mode = queueStore.playMode;
  if (mode === 'single' && autoAfterEnd) {
    // 单曲循环：重播当前（seek 0），无需重新加载
    playing.value = true;
    if (isVideoSong.value) {
      void bridge.mpvControl('seek', 0);
      return;
    }
    const audio = audioRef.value;
    if (audio) {
      audio.currentTime = 0;
      void audio.play().catch(() => {});
    }
    return;
  }
  const h = queueStore.nextByMode();
  if (h && h !== queueStore.currentHash) {
    const item = queueStore.queue.find((s) => s.hash === h);
    void loadSongByHash(h, item?.title ?? '');
  } else if (!h) {
    playing.value = false;
    // 视频源停在结尾：mpv --keep-open 会保持画面，停止以释放窗口
    if (isVideoSong.value) stopMpvPlayback();
  }
};

const toggleQueuePanel = (): void => {
  showQueuePanel.value = !showQueuePanel.value;
};

const playFromQueue = (hashToPlay: string): void => {
  const item = queueStore.queue.find((s) => s.hash === hashToPlay);
  if (!item) return;
  queueStore.play(item.hash, { title: item.title, artist: item.artist });
  loadSongByHash(item.hash, item.title);
  showQueuePanel.value = false;
};

const playPrev = (): void => {
  const h = queueStore.prev();
  if (h) {
    const item = queueStore.queue.find((s) => s.hash === h);
    loadSongByHash(h, item?.title ?? '');
  }
};

const playNext = (): void => {
  // 手动"下一首"：随机模式取随机曲；单曲循环/顺序按队列顺序（单曲循环只影响自动结束）
  const h = queueStore.playMode === 'shuffle' ? queueStore.nextByMode() : queueStore.next();
  if (h) {
    const item = queueStore.queue.find((s) => s.hash === h);
    loadSongByHash(h, item?.title ?? '');
  }
};

const removeFromQueue = (hashToRemove: string): void => {
  const wasCurrent = hashToRemove === queueStore.currentHash;
  queueStore.remove(hashToRemove);
  // 删除的是当前播放 → 自动切到队内下一首；队列已空则清空播放状态
  if (wasCurrent) {
    if (queueStore.queue.length) {
      const item = queueStore.queue[0];
      queueStore.play(item.hash, { title: item.title, artist: item.artist });
      loadSongByHash(item.hash, item.title);
    } else {
      queueStore.clear();
    }
  }
};

const moveUp = (hashToMove: string): void => queueStore.move(hashToMove, -1);
const moveDown = (hashToMove: string): void => queueStore.move(hashToMove, 1);
const moveTop = (hashToMove: string): void => queueStore.moveTop(hashToMove);
const clearQueue = (): void => {
  queueStore.clear();
};

/**
 * 按 hash 加载并播放（切歌共用）：同步 route query（供变调变速等依赖
 * hash.value 的逻辑使用），audio src 由 audioSrc computed 驱动。
 */
const loadSongByHash = async (hashToPlay: string, title?: string): Promise<void> => {
  if (!hashToPlay) return;
  // 切歌：作废进行中的 shift 请求与防抖，避免旧曲响应污染新曲状态
  shiftSeq++;
  if (shiftDebounceTimer) {
    clearTimeout(shiftDebounceTimer);
    shiftDebounceTimer = null;
  }
  shifting.value = false;
  // 同步 route query：hash computed 跟随，后续 applyShift()/变速变调用新曲
  if (hash.value !== hashToPlay || String(route.query.title ?? '') !== title) {
    await router.replace({ path: route.path, query: { ...route.query, hash: hashToPlay, title: title ?? '' } });
  }
  if (title) songTitle.value = title;
  try {
    const song: any = await fetchKtvSong(hashToPlay);
    if (!song) {
      MessagePlugin.warning('歌曲未找到');
      return;
    }
    songPath.value = song.path;
    noStems.value = Boolean(song.noStems);
    // 视频源判定 + 直出原文件（与 loadSong 一致）
    isVideoSong.value = !!song.hasVideo || VIDEO_EXT_RE.test(String(song.path ?? ''));
    // 纯音频：确保上一首视频源的 mpv 已停止（混排队列视频→音频切歌）
    if (!isVideoSong.value) stopMpvPlayback();
    if (isVideoSong.value) {
      mpvTracks.value = [];
      shiftPaths.value = null;
      currentTime.value = 0;
      await loadSavedLyrics(hashToPlay);
      await startMpvPlayback();
      return;
    }
    if (song.noStems || !song.isAnalyzed) trackMode.value = 'original';
    segments.value = [];
    shiftPaths.value = null;
    currentTime.value = 0;
    // 已存 synced 歌词（用户下载/编辑）：优先按 LRC 时间轴滚动显示
    await loadSavedLyrics(hashToPlay);
    if (!song.noStems && song.isAnalyzed) {
      await applyShift(hashToPlay);
    }
    playing.value = true;
    if (playLocation.value === 'server') {
      // 服务器播放：本地 audio 不发声，推给服务器声卡（applyShift 已更新 shiftPaths）
      audioRef.value?.pause();
      await serverPlayCurrent();
      return;
    }
    if (audioRef.value) {
      audioRef.value.currentTime = 0;
      void audioRef.value.play().catch(() => {});
    }
  } catch (error) {
    console.error('Failed to load song:', error);
    MessagePlugin.error(`加载失败: ${(error as Error).message}`);
  }
};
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
  background: rgb(0 0 0 / 30%);

  /* 播放器为深色自定义背景，而 TDesign 主题为浅色（text 按钮前景是深灰
     --td-text-color-primary）→ 上/下一首、歌单、返回等图标按钮在深底上看不清。
     这里统一提亮为浅色前景，保持 hover/禁用状态可辨。 */
  :deep(.t-button) {
    color: rgb(232 234 240 / 90%);

    &:hover:not(.t-is-disabled) {
      color: #fff;
      background: rgb(255 255 255 / 8%);
    }

    &.t-is-disabled {
      color: rgb(232 234 240 / 32%);
    }
  }

  /* 返回按钮：原生 button 自绘，彻底摆脱浅色主题变量（--td-text-color-primary 深灰）
     在深色玻璃顶栏下始终可辨：白色图标 + 圆形浅底 + hover 增亮 */
  .back-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 1px solid rgb(255 255 255 / 18%);
    border-radius: 50%;
    background: rgb(255 255 255 / 12%);
    color: #fff;
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
    transition:
      background-color 0.15s ease,
      border-color 0.15s ease;

    &:hover {
      background: rgb(255 255 255 / 22%);
      border-color: rgb(255 255 255 / 32%);
    }

    &:focus-visible {
      outline: 2px solid rgb(255 255 255 / 60%);
      outline-offset: 2px;
    }
  }

  /* 图标按钮 SVG 跟随文字色，避免主题默认深灰污染 */
  :deep(.t-button svg) {
    color: inherit;
  }
}

.song-name {
  font-size: 18px;
  font-weight: 600;
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.queue-controls {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: 4px;
}

/* 歌单面板（点歌机） */
.queue-panel {
  position: absolute;
  right: 20px;
  top: 64px;
  z-index: 10;
  width: 420px;
  max-height: 60vh;
  display: flex;
  flex-direction: column;
  background: rgba(16, 21, 38, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
  overflow: hidden;
  backdrop-filter: blur(8px);

  /* 歌单面板同为深色底：内部 text 按钮（清空/置顶/上移/下移/删除）前景提亮，
     避免浅色主题的深灰按钮在深底上看不清 */
  :deep(.t-button) {
    color: rgb(232 234 240 / 90%);

    &:hover:not(.t-is-disabled) {
      color: #fff;
      background: rgb(255 255 255 / 8%);
    }

    &.t-is-disabled {
      color: rgb(232 234 240 / 30%);
    }
  }
}

.queue-panel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  font-size: 14px;
  font-weight: 600;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.queue-panel__actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.queue-panel__empty {
  padding: 24px 14px;
  text-align: center;
  color: rgba(232, 234, 240, 0.5);
  font-size: 13px;
}

.queue-panel__list {
  overflow-y: auto;
  padding: 6px;
}

.queue-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
  transition: background-color 0.15s ease;

  &:hover {
    background: rgba(255, 255, 255, 0.06);
  }

  &.is-active {
    background: rgba(79, 195, 247, 0.16);
    .queue-item__title {
      color: #4fc3f7;
    }
  }
}

.queue-item__idx {
  width: 22px;
  text-align: center;
  font-size: 12px;
  color: rgba(232, 234, 240, 0.45);
  flex: 0 0 auto;
}

.queue-item__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
}

.queue-item__artist {
  color: rgba(232, 234, 240, 0.5);
  font-size: 12px;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.queue-item__ops {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
}

.ktv-player {
  position: relative;
}

.spacer {
  flex: 1;
}

/* 麦克风实时音准状态灯 */
.mic-status {
  min-width: 64px;
  padding: 2px 10px;
  border-radius: 12px;
  font-size: 13px;
  text-align: center;
  color: #e8eaf0;
  background: rgba(232, 234, 240, 0.12);

  &.mic-status--good {
    color: #7ce7a8;
    background: rgba(76, 175, 80, 0.22);
  }

  &.mic-status--high,
  &.mic-status--low {
    color: #ffd28a;
    background: rgba(255, 152, 0, 0.2);
  }

  &.mic-status--silence {
    color: rgba(232, 234, 240, 0.5);
  }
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

.shift-loading {
  font-size: 13px;
  color: #ff9f43;
  animation: shift-blink 1.2s ease-in-out infinite;
}

@keyframes shift-blink {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.45;
  }
}

/* 歌词滚动容器：自身可滚动 + 上下大留白（KTV 式居中滚动的关键）
   —— 不能用 flex 垂直居中：歌词超出可视区时首行会被裁到上方不可达，
      且初始（尚无激活行）不滚动会让视口停在歌词中部。
   上下留白（~38vh）保证首行/末行激活时也能平滑滚动到可视区中央。 */
.lyrics-area {
  flex: 1;
  overflow-y: auto;
  scrollbar-width: none;
  cursor: pointer;

  &::-webkit-scrollbar {
    display: none;
  }
}

.lyrics-scroll {
  width: min(860px, 90vw);
  margin: 0 auto;
  padding: 38vh 0 38vh;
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

/* 整行歌词（无词级时间轴）KTV 式渐变擦色：已唱部分高亮、未唱部分保持暗淡 */
.lyric-plain {
  display: inline;
}

.lyric-plain.is-fill {
  background-image: linear-gradient(
    90deg,
    #4fc3f7 0%,
    #aee7ff var(--fill, 0%),
    rgba(255, 255, 255, 0.28) var(--fill, 0%),
    rgba(255, 255, 255, 0.28) 100%
  );
  background-clip: text;
  -webkit-background-clip: text;
  color: transparent;
  text-shadow: none;
}

.lyric-word {
  display: inline-block;
  transition: color 0.2s ease;
}

.lyric-word.word-active {
  color: #4fc3f7;
}

/* CJK 罗马音/拼音注音：ruby 顶部小字，激活词时随主词高亮 */
.lyric-ruby {
  margin-right: 0.35em;
  ruby-position: over;
}

.lyric-ruby rt {
  display: block;
  font-size: 0.34em;
  line-height: 1.15;
  color: rgba(232, 234, 240, 0.45);
  letter-spacing: 0.02em;
}

.lyric-word.word-active .lyric-ruby rt {
  color: rgba(79, 195, 247, 0.8);
}

/* 参考音高小标（如 C4）：显示在词右侧，激活词时高亮 */
.lyric-pitch {
  margin-left: 0.25em;
  font-size: 0.32em;
  vertical-align: super;
  color: rgba(232, 234, 240, 0.35);
}

.lyric-word.word-active .lyric-pitch {
  color: rgba(79, 195, 247, 0.75);
}

.lyrics-empty {
  color: rgba(232, 234, 240, 0.4);
  font-size: 16px;
}

/* ─── TV 模式适配：字号放大 + 遥控控制条（与桌面共用组件，仅 tv-mode 渲染生效）─── */
.ktv-player--tv {
  /* TV 屏幕观看距离远：歌词与头部标题字号整体放大 */
  .song-name {
    font-size: 26px;
    max-width: none;
    min-width: 0;
    flex: 1 1 auto;
  }

  /* 歌名超长时内层文本滚动（全名完整展示，替代桌面 ellipsis 截断） */
  .song-name__text {
    display: inline-block;
    white-space: nowrap;
    vertical-align: bottom;

    &.is-scroll {
      animation: ktv-title-marquee 10s linear infinite alternate;
    }
  }

  .lyric-line {
    font-size: 52px;
    line-height: 1.7;
  }

  .lyrics-empty {
    font-size: 28px;
  }
}

/* 歌名 marquee：从 0 滚动到文本溢出距离（--title-dist 由 measureTitleOverflow 写入） */
@keyframes ktv-title-marquee {
  from {
    transform: translateX(0);
  }

  to {
    transform: translateX(calc(-1 * var(--title-dist, 0px)));
  }
}

/* TV 遥控控制条：底部一排大按钮，v-focusable 全局焦点体系可左右/上下到达 */
.player-tv-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
  padding: 18px 0;
  background: linear-gradient(0deg, rgb(0 0 0 / 78%), rgb(0 0 0 / 25%));
  pointer-events: auto;
}

.tv-bar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 64px;
  height: 64px;
  padding: 0 20px;
  border: 2px solid rgb(255 255 255 / 16%);
  border-radius: 14px;
  background: rgb(255 255 255 / 10%);
  color: #fff;
  font-size: 26px;
  line-height: 1;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    transform 0.15s ease;

  span {
    font-size: 22px;
  }

  &.is-primary {
    background: rgb(79 195 247 / 30%);
    border-color: rgb(79 195 247 / 70%);
  }

  &.is-disabled {
    opacity: 0.4;
    cursor: default;
  }
}

/* 变速/变调步进组：label + 减/加 + 当前值（组内不整体聚焦，仅 ± 按钮各自可聚焦） */
.tv-bar-group {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0 6px;
  padding: 0 10px;
  border-left: 1px solid rgb(255 255 255 / 14%);
  border-right: 1px solid rgb(255 255 255 / 14%);
}

.tv-bar-group__label {
  color: rgb(232 234 240 / 70%);
  font-size: 18px;
}

.tv-bar-group__value {
  min-width: 52px;
  text-align: center;
  color: #fff;
  font-size: 22px;
  font-variant-numeric: tabular-nums;
}

.tv-bar-btn--step {
  min-width: 48px;
  height: 48px;
  padding: 0 12px;
  font-size: 24px;
}
</style>
