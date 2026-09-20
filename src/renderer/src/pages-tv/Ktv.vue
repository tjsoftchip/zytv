<template>
  <div class="tv-ktv">
    <div class="tv-toolbar">
      <div class="tv-chip tv-chip--title">
        <t-icon name="music" />
        <span>{{ t('pages.ktv.title') }}</span>
      </div>

      <div v-focusable="{ id: 'btn-dir' }" class="tv-chip" @click="openDirBrowser">
        <t-icon name="folder" />
        <span>{{ dir || t('pages.ktv.selectDir') }}</span>
      </div>

      <div
        v-focusable="{ id: 'btn-scan' }"
        class="tv-chip"
        :class="[{ 'is-disabled': !dir || scanning }]"
        @click="handleScan"
      >
        <t-icon name="cloud-download" />
        <span>{{ scanning ? t('common.loading') : t('pages.ktv.scan') }}</span>
      </div>

      <div
        v-focusable="{ id: 'btn-analyze-all' }"
        class="tv-chip"
        :class="[{ 'is-disabled': !total }]"
        @click="handleAnalyzeAll"
      >
        <t-icon name="play-circle" />
        <span>{{ t('pages.ktv.analyzeAll') }}</span>
      </div>

      <div v-focusable="{ id: 'btn-import-playlist' }" class="tv-chip" @click="openImportPanel">
        <t-icon name="playlist-add" />
        <span>{{ t('pages.ktv.importPlaylist') }}</span>
      </div>

      <!-- 排行榜入口：今日/本周/总榜 + 同曲 VS -->
      <div v-focusable="{ id: 'btn-score-rank' }" class="tv-chip" @click="router.push('/tv/score-rank')">
        <t-icon name="chart-bar" />
        <span>{{ t('pages.ktv.rank') }}</span>
      </div>

      <!-- 语音遥控：麦克风按钮（录音 → whisper 转写 → 意图执行） -->
      <tv-voice-control />

      <div
        v-focusable="{ id: 'btn-cancel' }"
        class="tv-chip"
        :class="[{ 'is-disabled': !analysisRunning }]"
        @click="handleCancelAll"
      >
        <t-icon name="stop" />
        <span>{{ t('pages.ktv.cancelAll') }}</span>
      </div>

      <div
        v-focusable="{ id: 'btn-artifacts' }"
        class="tv-chip"
        title="打开当前 KTV 产物/歌词保存目录"
        @click="handleOpenArtifactsDir"
      >
        <t-icon name="folder" />
        <span>{{ t('pages.ktv.openArtifactsDir') }}</span>
      </div>

      <div v-if="analysisRunning" class="tv-ktv__progress">
        <t-icon name="loading" />
        <span>{{ analysisLabel }}</span>
      </div>
    </div>

    <!-- 首次使用：分析环境未就绪提示 -->
    <div v-if="readinessChecked && !readiness.ready" class="tv-ktv-alert">
      <div class="tv-ktv-alert__title">
        <t-icon name="error-circle" />
        <span>{{ t('pages.ktv.envNotReady') }}</span>
      </div>
      <div v-for="check in unreadyChecks" :key="check.key" class="tv-ktv-alert__item">{{ t(check.hintKey) }}</div>
      <div v-if="envInit.running" class="tv-ktv-alert__progress">
        <t-icon name="loading" />
        <span>{{ t('pages.ktv.envInitProgress') }} {{ envInit.pct }}%</span>
      </div>
      <div v-if="envInit.error" class="tv-ktv-alert__item tv-ktv-alert__error">{{ envInit.error }}</div>
      <div class="tv-ktv-alert__actions">
        <div
          v-if="!envInit.running && hasFixableGap"
          v-focusable="{ id: 'btn-env-init' }"
          class="tv-chip is-primary"
          @click="handleEnvInit"
        >
          <t-icon name="download" />
          <span>{{ t('pages.ktv.envInit') }}</span>
        </div>
        <div
          v-focusable="{ id: 'btn-readiness' }"
          class="tv-chip is-primary tv-ktv-alert__retry"
          @click="checkReadiness"
        >
          <t-icon name="refresh" />
          <span>{{ t('pages.ktv.retryInit') }}</span>
        </div>
      </div>
    </div>

    <div v-if="loading" class="tv-empty">{{ t('common.loading') }}</div>
    <div v-else-if="!items.length" class="tv-empty">
      <span>{{ t('pages.ktv.empty') }}</span>
    </div>

    <template v-else>
      <div class="tv-ktv-list">
        <div v-for="(song, idx) in items" :key="song.id" class="tv-ktv-row">
          <div
            v-focusable="{ id: `item-${idx}` }"
            class="tv-ktv-row__main"
            :class="[{ 'is-analyzed': isAnalyzed(song) }]"
            @click="handleRow(song)"
          >
            <div class="tv-ktv-row__title">
              {{ song.title || song.name }}
              <span v-if="song.hasVideo" class="tv-ktv-row__video-tag">{{ t('pages.ktv.videoTag') }}</span>
            </div>
            <div class="tv-ktv-row__artist">{{ tvArtist(song.artist) }}</div>
            <div class="tv-ktv-row__album">{{ tvAlbum(song.album) }}</div>
            <div class="tv-ktv-row__dur">{{ formatDuration(song.durationSecs) }}</div>
            <div class="tv-ktv-row__status" :class="`tv-ktv-status--${statusOf(song)}`">{{ statusLabel(song) }}</div>
          </div>
          <!-- 行操作：点歌 / 播放 / 歌词（各自可聚焦，遥控左右可达；选中确认即执行） -->
          <div class="tv-ktv-row__ops">
            <div v-focusable="{ id: `enq-${idx}` }" class="tv-row-op" title="点歌" @click="enqueueSong(song)">
              <t-icon name="music" />
              <span>{{ t('pages.ktv.enqueue') }}</span>
            </div>
            <div v-focusable="{ id: `play-${idx}` }" class="tv-row-op" title="播放" @click="playSong(song)">
              <t-icon name="play-circle" />
              <span>{{ t('pages.ktv.play') }}</span>
            </div>
            <div v-focusable="{ id: `lyr-${idx}` }" class="tv-row-op" title="歌词" @click="openLyrics(song)">
              <t-icon name="text" />
              <span>{{ t('pages.ktv.lyrics') }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="tv-pagination">
        <div
          v-focusable="{ id: 'btn-prev' }"
          class="tv-page-btn"
          :class="[{ 'is-disabled': page <= 1 }]"
          @click="changePage(page - 1)"
        >
          <t-icon name="chevron-left" />
          <span>{{ t('common.prev') }}</span>
        </div>
        <div class="tv-pagination__info">{{ page }} / {{ pagecount || 1 }}</div>
        <div
          v-focusable="{ id: 'btn-next' }"
          class="tv-page-btn"
          :class="[{ 'is-disabled': page >= pagecount }]"
          @click="changePage(page + 1)"
        >
          <span>{{ t('common.next') }}</span>
          <t-icon name="chevron-right" />
        </div>
      </div>
    </template>

    <!-- 目录浏览浮层（Kodi 式：列出子目录、进入、选中） -->
    <div v-if="showDirBrowser" class="tv-overlay">
      <div class="tv-overlay__panel tv-dir-panel">
        <div class="tv-subtitle">{{ t('pages.ktv.selectDir') }}</div>
        <div class="tv-dir-path">{{ dirBrowserPath || '/' }}</div>
        <div class="tv-dir-list">
          <div v-if="dirBrowserPath" v-focusable="{ id: 'dir-up' }" class="tv-source-item" @click="dirBrowserUp">
            <t-icon name="chevron-up" />
            <span>..</span>
          </div>
          <div
            v-for="(dirItem, dIdx) in dirBrowserList"
            :key="dirItem.path"
            v-focusable="{ id: `dir-${dIdx}` }"
            class="tv-source-item"
            @click="dirBrowserEnter(dirItem)"
          >
            <t-icon name="folder" />
            <span>{{ dirItem.name }}</span>
          </div>
        </div>
        <div class="tv-dir-actions">
          <div v-focusable="{ id: 'dir-confirm' }" class="tv-chip is-primary" @click="dirBrowserConfirm">
            <t-icon name="check" />
            <span>{{ t('common.confirm') }}</span>
          </div>
          <div v-focusable="{ id: 'dir-cancel' }" class="tv-chip" @click="closeDirBrowser">
            <t-icon name="close" />
            <span>{{ t('common.cancel') }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 歌单导入浮层：粘贴文本/选文件 → 匹配 → 确认入列 -->
    <div v-if="showImportPanel" class="tv-overlay">
      <div class="tv-overlay__panel tv-import-panel">
        <!-- 第一步：输入 -->
        <template v-if="importStep === 'input'">
          <div class="tv-subtitle">{{ t('pages.ktv.importPlaylist') }}</div>
          <div class="tv-dir-actions">
            <div v-focusable="{ id: 'imp-paste' }" class="tv-chip is-primary" @click="openImportKeyboard">
              <t-icon name="edit" />
              <span>{{ t('pages.ktv.importPaste') }}</span>
            </div>
            <div v-focusable="{ id: 'imp-file' }" class="tv-chip" @click="pickImportFile">
              <t-icon name="file" />
              <span>{{ t('pages.ktv.importFile') }}</span>
            </div>
            <div v-focusable="{ id: 'imp-close' }" class="tv-chip" @click="closeImportPanel">
              <t-icon name="close" />
              <span>{{ t('common.cancel') }}</span>
            </div>
          </div>
          <div v-if="importError" class="tv-ktv-alert__error">{{ importError }}</div>
        </template>

        <!-- 第二步：匹配结果确认 -->
        <template v-else>
          <div class="tv-subtitle">
            {{ t('pages.ktv.importSummary', [importSummary.exact, importSummary.multi, importSummary.miss]) }}
          </div>
          <div class="tv-import-list">
            <template v-for="(r, rIdx) in importResults" :key="rIdx">
              <!-- exact：直接可入列 -->
              <div
                v-if="r.state === 'exact'"
                v-focusable="{ id: `imp-r-${rIdx}` }"
                class="tv-source-item"
                :class="[{ 'is-active': importPicked.has(rIdx) }]"
                @click="toggleImportPick(rIdx, r.candidates[0])"
              >
                <t-icon :name="importPicked.has(rIdx) ? 'check-circle' : 'plus'" />
                <span
                  >{{ r.entry.name
                  }}<em v-if="r.entry.singer" class="tv-import-singer"> - {{ r.entry.singer }}</em></span
                >
              </div>
              <!-- multi：展开候选手选 -->
              <template v-else-if="r.state === 'multi'">
                <div class="tv-import-group">
                  {{ r.entry.name }}<em v-if="r.entry.singer" class="tv-import-singer"> - {{ r.entry.singer }}</em>
                </div>
                <div
                  v-for="(c, cIdx) in r.candidates"
                  :key="`${rIdx}-${c.id}`"
                  v-focusable="{ id: `imp-r-${rIdx}-${cIdx}` }"
                  class="tv-source-item"
                  :class="[{ 'is-active': importPicked.has(rIdx) && importChoice.get(rIdx)?.id === c.id }]"
                  @click="toggleImportPick(rIdx, c)"
                >
                  <t-icon :name="importChoice.get(rIdx)?.id === c.id ? 'check-circle' : 'plus'" />
                  <span>{{ c.title }} - {{ c.artist }}</span>
                </div>
              </template>
              <!-- miss：提示未匹配 -->
              <div v-else class="tv-import-group is-miss">
                {{ r.entry.name }}<em v-if="r.entry.singer" class="tv-import-singer"> - {{ r.entry.singer }}</em>
                <span class="tv-import-miss">{{ t('pages.ktv.importMiss') }}</span>
              </div>
            </template>
          </div>
          <div class="tv-dir-actions">
            <div v-focusable="{ id: 'imp-enqueue' }" class="tv-chip is-primary" @click="enqueueImported">
              <t-icon name="playlist-add" />
              <span>{{ t('pages.ktv.importEnqueue', [importPicked.size]) }}</span>
            </div>
            <div v-focusable="{ id: 'imp-back' }" class="tv-chip" @click="importStep = 'input'">
              <t-icon name="chevron-left" />
              <span>{{ t('common.back') }}</span>
            </div>
          </div>
        </template>
      </div>
    </div>

    <!-- 歌单粘贴软键盘 -->
    <tv-soft-keyboard
      v-model:visible="showImportKeyboard"
      mode="text"
      :initial="importText"
      :suggest="false"
      @input="importText = $event"
      @confirm="onImportTextConfirm"
    />

    <!-- 歌词浮层：列表页直接查看已存歌词（synced LRC > lines），不进播放页 -->
    <div v-if="showLyricsPanel" class="tv-overlay">
      <div class="tv-overlay__panel tv-lyrics-panel">
        <div class="tv-subtitle">{{ lyricsSong?.title || '' }}</div>
        <div v-if="lyricsSong?.artist" class="tv-lyrics-artist">{{ tvArtist(lyricsSong.artist) }}</div>
        <div class="tv-lyrics-body">
          <div v-if="lyricsLoading" class="tv-empty">{{ t('common.loading') }}</div>
          <div v-else-if="lyricsError" class="tv-empty">{{ lyricsError }}</div>
          <div v-else-if="!lyricsPreviewLines.length" class="tv-empty">{{ t('pages.ktv.lyricsEmpty') }}</div>
          <div v-else class="tv-lyrics-lines">
            <div v-for="(line, li) in lyricsPreviewLines" :key="li" class="tv-lyrics-line">{{ line }}</div>
          </div>
        </div>
        <div class="tv-dir-actions">
          <div v-focusable="{ id: 'lyr-close' }" class="tv-chip is-primary" @click="closeLyricsPanel">
            <t-icon name="close" />
            <span>{{ t('common.close') }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import {
  fetchKtvAnalysisStatus,
  fetchKtvConfig,
  fetchKtvEnvStatus,
  fetchKtvLyrics,
  fetchKtvReadiness,
  fetchKtvSongs,
  ktvAnalyze,
  ktvCancelAnalysis,
  ktvEnvInit,
  ktvScan,
} from '@/api/ktv';
import TvVoiceControl from '@/pages-tv/components/TvVoiceControl.vue';
import { getKtvQueueStore } from '@/store/modules/ktvQueue';
import { focusTo } from '@/tv/keymap';
import { useTvOverlay } from '@/tv/useTvOverlay';
import { bridge } from '@/utils/bridge';
import type { IPlaylistEntry } from '@/utils/playlistImport';
import { parsePlaylistFile, parsePlaylistText } from '@/utils/playlistImport';
import type { IKtvSongLike, IMatchResult } from '@/utils/playlistMatch';
import { matchPlaylist, matchSummary } from '@/utils/playlistMatch';

const { t } = useI18n();
const router = useRouter();

/** 分析环境就绪状态（首次使用引导提示条） */
const readiness = ref<{
  ready: boolean;
  checks: Array<{ key: string; ok: boolean; hintKey: string; fixable?: boolean }>;
}>({
  ready: true,
  checks: [],
});
const readinessChecked = ref(false);

const unreadyChecks = computed(() => readiness.value.checks.filter((c) => !c.ok));

/** 是否有可通过"一键初始化"自动修复的缺口（venv/分离模型） */
const hasFixableGap = computed(() => readiness.value.checks.some((c) => !c.ok && c.fixable));

/** 一键初始化进度（POST /v1/ktv/env/init 触发；GET /v1/ktv/env/status 轮询） */
const envInit = ref<{ running: boolean; stage: string; pct: number; msg: string; error: string | null }>({
  running: false,
  stage: 'idle',
  pct: 0,
  msg: '',
  error: null,
});

let envInitTimer: ReturnType<typeof setInterval> | null = null;

const stopEnvInitPoll = (): void => {
  if (envInitTimer) {
    clearInterval(envInitTimer);
    envInitTimer = null;
  }
};

const handleEnvInit = async (): Promise<void> => {
  if (envInit.value.running) return;
  try {
    const resp = await ktvEnvInit();
    if (resp) {
      envInit.value = resp;
      if (resp.running) startEnvInitPoll();
    }
  } catch {
    // 初始化触发失败静默，readiness 仍显示缺口
  }
};

/** 初始化期间每 2s 轮询进度；结束（done/error）后刷新 readiness */
const startEnvInitPoll = (): void => {
  stopEnvInitPoll();
  envInitTimer = setInterval(async () => {
    try {
      const resp = await fetchKtvEnvStatus();
      if (!resp) return;
      envInit.value = resp;
      if (!resp.running && envInitTimer) {
        stopEnvInitPoll();
        await checkReadiness();
        if (readiness.value.ready) focusTo('btn-dir');
        else focusTo('btn-env-init');
      }
    } catch {
      // 轮询失败静默，等待下次
    }
  }, 2_000);
};

const checkReadiness = async (): Promise<void> => {
  try {
    const resp = await fetchKtvReadiness();
    if (resp) {
      readiness.value = resp;
      readinessChecked.value = true;
      // 初始化成功后缺口消失：若正在轮询则停止
      if (readiness.value.ready) stopEnvInitPoll();
    }
  } catch {
    // 检测失败静默，不阻塞页面
  }
};

const dir = ref('');
const items = ref<Array<Record<string, any>>>([]);
const page = ref(1);
const pagecount = ref(1);
const total = ref(0);
const loading = ref(false);
const scanning = ref(false);
/** 强制重新扫描：忽略已入库记录，重新全量 upsert */
const force = ref(false);

const analysis = ref<{ running: boolean; pending: boolean; items: Array<Record<string, any>> }>({
  running: false,
  pending: false,
  items: [],
});

const analysisRunning = computed(() => analysis.value.running);
const analysisLabel = computed(() => {
  const running = analysis.value.items.find((i) => i.status === 'running');
  if (!running) return '';
  return `${running.msg || t('pages.ktv.analyzing')} ${running.pct ?? 0}%`;
});

const analysisOf = (id: string): Record<string, any> | undefined => analysis.value.items.find((i) => i.hash === id);

const isAnalyzed = (song: Record<string, any>): boolean => !!(song.isAnalyzed && !song.error);

const statusOf = (song: Record<string, any>): string => {
  const a = analysisOf(song.id);
  if (a?.status === 'running') return 'running';
  if (a?.status === 'queued') return 'queued';
  if (song.error) return 'error';
  if (song.isAnalyzed) return 'done';
  if (a?.status === 'cancelled') return 'cancelled';
  return 'queued';
};

const statusLabel = (song: Record<string, any>): string => {
  switch (statusOf(song)) {
    case 'running':
      return t('pages.ktv.statusRunning');
    case 'error':
      return t('pages.ktv.statusError');
    case 'done':
      return t('pages.ktv.statusDone');
    case 'cancelled':
      return t('pages.ktv.statusCancelled');
    default:
      return t('pages.ktv.statusQueued');
  }
};

const formatDuration = (secs?: number): string => {
  const n = Number(secs) || 0;
  const m = Math.floor(n / 60);
  const s = Math.floor(n % 60);
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `0:${String(s).padStart(2, '0')}`;
};

/** 歌手列兜底：DB 默认 'Unknown Artist'（无标签本地文件）→ 显示"未知"占位 */
const tvArtist = (artist?: string | null): string => {
  const v = String(artist ?? '').trim();
  return !v || v === 'Unknown Artist' || v === 'unknown' ? t('common.unknown') : v;
};

/** 专辑列兜底：无专辑信息显示短横占位 */
const tvAlbum = (album?: string | null): string => {
  const v = String(album ?? '').trim();
  return v || '—';
};

const PAGE_SIZE = 30;

/** 当前遥控焦点所在行索引（item-N / 行内操作 enq-N play-N lyr-N），用于轮询刷新后原位恢复 */
const focusedRowIndex = (): number | null => {
  const id = focusedId();
  const m = id ? /^(?:item|enq|play|lyr)-(\d+)$/.exec(id) : null;
  return m ? Number(m[1]) : null;
};

/** 当前遥控焦点元素的 data-focus-id（item-N / 行操作 / btn-* 均可），无焦点返回 null */
const focusedId = (): string | null => {
  const focused = document.querySelector('.tv-focused');
  return focused?.getAttribute('data-focus-id') ?? null;
};

const fetchTable = async (opts?: { preserveFocus?: boolean }): Promise<void> => {
  loading.value = true;
  const prevRow = focusedRowIndex();
  const prevId = focusedId();
  try {
    const resp = await fetchKtvSongs({
      pageNum: page.value,
      pageSize: PAGE_SIZE,
    });
    const list = resp?.list ?? [];
    items.value = list.map((item: any) => ({
      id: item.id ?? '',
      title: item.title ?? '',
      artist: item.artist ?? '',
      album: item.album ?? '',
      durationSecs: Number(item.durationSecs) || 0,
      isAnalyzed: !!item.isAnalyzed,
      hasVideo: !!item.hasVideo,
      error: item.error ?? '',
    }));
    total.value = Number(resp?.total) || 0;
    pagecount.value = Math.max(1, Math.ceil(total.value / PAGE_SIZE));
    requestAnimationFrame(() => {
      // 轮询刷新原位恢复，分几种情况：
      //  1) 焦点在列表行内（item-N 主体，或 enq-N/play-N/lyr-N 行操作按钮）且行仍在范围内
      //     → 恢复原 id（操作按钮也恢复自身，不拉回主体）；行索引越界则回落首行；
      //  2) 焦点在顶部工具栏按钮（btn-*，如选目录/分析全部/产物目录）→ 回到原按钮，
      //     避免 3s 轮询把用户从顶部操作拉回列表首行；
      //  3) 其余（首次进入/翻页/扫描后/行数缩减越界）→ 回落首行或目录按钮
      if (opts?.preserveFocus) {
        if (prevRow != null && prevRow < items.value.length) {
          if (prevId && /^(?:enq|play|lyr)-/.test(prevId)) focusTo(prevId);
          else focusTo(`item-${prevRow}`);
          return;
        }
        if (prevId && /^btn-/.test(prevId)) {
          focusTo(prevId);
          return;
        }
      }
      if (items.value.length) focusTo('item-0');
      else focusTo('btn-dir');
    });
  } catch {
    items.value = [];
    total.value = 0;
    pagecount.value = 1;
    requestAnimationFrame(() => {
      if (items.value.length) focusTo('item-0');
      else focusTo('btn-dir');
    });
  } finally {
    loading.value = false;
  }
};

const changePage = (next: number): void => {
  if (next < 1 || (pagecount.value && next > pagecount.value)) return;
  page.value = next;
  fetchTable();
};

let pollTimer: ReturnType<typeof setInterval> | null = null;
/** 上一轮是否处于"有任务"状态（用于捕捉 忙→空闲 转折点，分析完成时刷新列表与 readiness） */
let lastBusy = false;

const pollAnalysis = (): void => {
  if (pollTimer) return;
  pollTimer = setInterval(async () => {
    try {
      const resp = await fetchKtvAnalysisStatus();
      if (resp) {
        analysis.value = resp;
        const busy = !!(resp.running || resp.pending);
        // 仅在有任务在跑、或刚由忙转闲（完成/失败）时才刷新列表：
        // 空闲且无变化时跳过 fetchTable，避免 3s 轮询整页 loading 闪烁 +
        // 列表重建打断正在进行的目录浏览/重新扫描等操作（分析全部完成后
        // 的徽标更新靠 busy→idle 转折点一次刷新即可）。
        // 目录浏览浮层打开时同样跳过：busy 期间的 fetchTable 会触发 rAF focusTo，
        // 把遥控焦点从浮层 dir-* 导航抢回列表，导致无法选目录重新入库。
        // preserveFocus：轮询刷新不把遥控焦点拉回首行，用户停留在顶部工具栏/任意行
        // 操作（目录选择/扫描/初始化等）时不被 3s 轮询打断。
        if (!showDirBrowser.value && (busy || (lastBusy && !busy))) {
          fetchTable({ preserveFocus: true });
        }
        // busy→idle：whisper/对齐模型可能已在分析过程中按需下载完成，
        // 重新拉取 readiness，让"缺少转写模型缓存"提示自动消失
        if (lastBusy && !busy) checkReadiness();
        lastBusy = busy;
      }
    } catch {
      // 轮询失败静默
    }
  }, 3_000);
};

// ─── 目录浏览（与 Library 的 Kodi 式浮层一致，bridge.readDir 桌面走 IPC / Web 走 HTTP）───
const showDirBrowser = ref(false);
const dirBrowserPath = ref('');
const dirBrowserList = ref<Array<{ name: string; path: string }>>([]);

const openDirBrowser = async (): Promise<void> => {
  showDirBrowser.value = true;
  const start = dir.value || (await bridge.getPathSystem('home')) || '/';
  dirBrowserPath.value = start;
  await loadDirBrowser();
  requestAnimationFrame(() => focusTo(dirBrowserList.value.length ? 'dir-0' : 'dir-up'));
};

const loadDirBrowser = async (): Promise<void> => {
  try {
    const entries = await bridge.readDir(dirBrowserPath.value || '/', 0, { directoriesOnly: true });
    dirBrowserList.value = entries
      .map((p) => p.replace(/[\\/]+$/, ''))
      .filter((p) => p !== dirBrowserPath.value && p !== (dirBrowserPath.value || '/'))
      .map((p) => ({ name: p.split(/[\\/]/).pop() || p, path: p }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    dirBrowserList.value = [];
  }
};

const dirBrowserEnter = async (item: { name: string; path: string }): Promise<void> => {
  dirBrowserPath.value = item.path;
  await loadDirBrowser();
  requestAnimationFrame(() => focusTo(dirBrowserList.value.length ? 'dir-0' : 'dir-up'));
};

const dirBrowserUp = async (): Promise<void> => {
  const parts = dirBrowserPath.value.split('/').filter(Boolean);
  parts.pop();
  dirBrowserPath.value = parts.length ? `/${parts.join('/')}` : '';
  await loadDirBrowser();
  requestAnimationFrame(() => focusTo(dirBrowserList.value.length ? 'dir-0' : 'dir-up'));
};

const dirBrowserConfirm = (): void => {
  dir.value = dirBrowserPath.value;
  closeDirBrowser();
  page.value = 1;
  fetchTable();
};

const closeDirBrowser = (): void => {
  showDirBrowser.value = false;
  requestAnimationFrame(() => focusTo('btn-dir'));
};

useTvOverlay({
  visible: showDirBrowser,
  closedId: 'btn-dir',
  onClose: () => {
    showDirBrowser.value = false;
  },
});

// ─── 操作 ───
const handleScan = async (): Promise<void> => {
  if (!dir.value) return;
  scanning.value = true;
  try {
    await ktvScan({ dir: dir.value, force: force.value });
    page.value = 1;
    await fetchTable();
  } finally {
    scanning.value = false;
  }
};

/** 行确认：未分析/失败 → 入队单曲分析；已分析 → 跳转播放 */
const handleRow = async (song: Record<string, any>): Promise<void> => {
  if (isAnalyzed(song)) {
    // 已分析：跳转 TV KTV 播放页
    await router.push({
      name: 'TvKtvPlayer',
      query: { hash: song.id, title: song.title || song.name },
    });
    return;
  }
  const a = analysisOf(song.id);
  if (a?.status === 'running' || a?.status === 'queued') return;
  try {
    await ktvAnalyze({ hashes: [song.id] });
  } catch {
    // 入队失败保持现状
  }
};

const queueStore = getKtvQueueStore();

/** 点歌：加入点歌机队列（不打断当前播放）。TV 列表页纯点歌机语义：入队后留在列表继续点 */
const enqueueSong = (song: Record<string, any>): void => {
  queueStore.enqueue({ hash: song.id, title: song.title || song.name, artist: song.artist || '' });
};

/* ---------- 歌单导入 ---------- */
const showImportPanel = ref(false);
const importStep = ref<'input' | 'confirm'>('input');
const showImportKeyboard = ref(false);
const importText = ref('');
const importError = ref('');
const importResults = ref<IMatchResult[]>([]);
const importSummary = computed(() => matchSummary(importResults.value));
/** 已勾选条目：索引 → 选中的曲库项（exact 默认勾选） */
const importPicked = ref<Set<number>>(new Set());
const importChoice = ref<Map<number, IKtvSongLike>>(new Map());

const openImportPanel = (): void => {
  importStep.value = 'input';
  importError.value = '';
  showImportPanel.value = true;
  requestAnimationFrame(() => focusTo('imp-paste'));
};

const closeImportPanel = (): void => {
  showImportPanel.value = false;
  importText.value = '';
  importResults.value = [];
  importPicked.value = new Set();
  importChoice.value = new Map();
};

const openImportKeyboard = (): void => {
  showImportKeyboard.value = true;
};

/** 解析 + 匹配：exact 默认全选，multi 留待手选 */
const runImportMatch = (entries: IPlaylistEntry[]): void => {
  if (!entries.length) {
    importError.value = t('pages.ktv.importEmpty');
    return;
  }
  const library: IKtvSongLike[] = items.value.map((s: any) => ({
    id: s.id,
    title: s.title || s.name || '',
    artist: s.artist || '',
    album: s.album || '',
  }));
  importResults.value = matchPlaylist(entries, library);
  const picked = new Set<number>();
  const choice = new Map<number, IKtvSongLike>();
  importResults.value.forEach((r, idx) => {
    if (r.state === 'exact' && r.candidates[0]) {
      picked.add(idx);
      choice.set(idx, r.candidates[0]);
    }
  });
  importPicked.value = picked;
  importChoice.value = choice;
  importStep.value = 'confirm';
  requestAnimationFrame(() => focusTo('imp-r-0'));
};

const onImportTextConfirm = (value: string): void => {
  showImportKeyboard.value = false;
  importText.value = String(value ?? '');
  runImportMatch(parsePlaylistText(importText.value));
};

/** 选本地 txt/m3u 文件导入 */
const pickImportFile = async (): Promise<void> => {
  try {
    const resp = await bridge.selectFileDialog({
      filters: [{ name: 'Playlist', extensions: ['txt', 'm3u', 'm3u8'] }],
    });
    if (!Array.isArray(resp) || !resp.length) return;
    const entries = await parsePlaylistFile(resp[0]);
    runImportMatch(entries);
  } catch (error) {
    importError.value = `${t('common.error')}: ${(error as Error).message}`;
  }
};

/** 勾选/取消一条（exact 切换勾选；multi 选定候选） */
const toggleImportPick = (idx: number, song: IKtvSongLike | undefined): void => {
  if (!song) return;
  const next = new Set(importPicked.value);
  const choice = new Map(importChoice.value);
  if (importResults.value[idx]?.state === 'exact' && next.has(idx)) {
    next.delete(idx);
    choice.delete(idx);
  } else {
    next.add(idx);
    choice.set(idx, song);
  }
  importPicked.value = next;
  importChoice.value = choice;
};

/** 确认入列：勾选项按曲库顺序入队，清空选择回列表 */
const enqueueImported = (): void => {
  const chosen = [...importChoice.value.entries()]
    .filter(([idx]) => importPicked.value.has(idx))
    .sort((a, b) => a[0] - b[0]);
  for (const [, song] of chosen) {
    queueStore.enqueue({ hash: song.id, title: song.title, artist: song.artist });
  }
  closeImportPanel();
};

/** 播放：置为队首并立即跳播放页（未分析则回落到 handleRow 的分析/排队逻辑） */
const playSong = async (song: Record<string, any>): Promise<void> => {
  if (!isAnalyzed(song)) {
    await handleRow(song);
    return;
  }
  queueStore.play(song.id, { title: song.title || song.name, artist: song.artist || '' });
  await router.push({
    name: 'TvKtvPlayer',
    query: { hash: song.id, title: song.title || song.name },
  });
};

// ─── 歌词浮层（TV 列表页查看歌词，不进播放页）──────────────────────────────
const showLyricsPanel = ref(false);
/** 浮层当前歌曲（用于拉取 {hash}.lyrics.json 的 lines / synced LRC） */
const lyricsSong = ref<Record<string, any> | null>(null);
const lyricsLines = ref<string[]>([]);
const lyricsSynced = ref('');
const lyricsLoading = ref(false);
const lyricsError = ref('');

/** 从 synced LRC 纯文本剥离 [mm:ss] 时间戳得到可读歌词行 */
const stripLrcTimestamps = (lrc: string): string[] =>
  lrc
    .split('\n')
    .map((line) => line.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim())
    .filter(Boolean);

/** 浮层展示行：synced LRC 剥时间戳 > 已存 lines（align 模式普通文本行） */
const lyricsPreviewLines = computed(() => {
  const syncedLines = stripLrcTimestamps(lyricsSynced.value);
  return syncedLines.length ? syncedLines : lyricsLines.value;
});

/** 打开歌词浮层：拉取已存歌词（lines 或 synced LRC），不上播放页 */
const openLyrics = async (song: Record<string, any>): Promise<void> => {
  lyricsSong.value = song;
  lyricsLines.value = [];
  lyricsSynced.value = '';
  lyricsError.value = '';
  lyricsLoading.value = true;
  showLyricsPanel.value = true;
  try {
    const resp: any = await fetchKtvLyrics(song.id);
    lyricsSynced.value = typeof resp?.synced === 'string' ? resp.synced : '';
    lyricsLines.value = Array.isArray(resp?.lines) ? resp.lines.map((l: unknown) => String(l)) : [];
  } catch {
    lyricsError.value = String(t('pages.ktv.lyricsLoadFailed') || '歌词加载失败');
  } finally {
    lyricsLoading.value = false;
  }
};

const closeLyricsPanel = (): void => {
  showLyricsPanel.value = false;
  lyricsSong.value = null;
};

useTvOverlay({
  visible: showLyricsPanel,
  openedId: 'lyr-close',
  closedId: 'btn-dir',
  onClose: closeLyricsPanel,
});

const handleAnalyzeAll = async (): Promise<void> => {
  if (!total.value) return;
  try {
    await ktvAnalyze({ all: true });
  } catch {
    // 失败保持现状
  }
};

const handleCancelAll = async (): Promise<void> => {
  if (!analysisRunning.value) return;
  try {
    await ktvCancelAnalysis({ all: true });
  } catch {
    // 失败保持现状
  }
};

/** 打开当前 KTV 产物/歌词保存目录（便于在 TV 上定位/清理 {hash} 前缀分析产物） */
const handleOpenArtifactsDir = async (): Promise<void> => {
  try {
    const resp = await fetchKtvConfig();
    const dir = resp?.dir;
    if (dir) await bridge.openPath(dir);
  } catch {
    // 打开失败静默
  }
};

onMounted(() => {
  fetchTable();
  pollAnalysis();
  checkReadiness();
});

onBeforeUnmount(() => {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  stopEnvInitPoll();
});
</script>
<style scoped>
.tv-ktv {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 20px;
}

/* 歌词浮层面板（列表面直接看词，复用 tv-theme 的 .tv-overlay/.tv-subtitle/.tv-dir-actions） */
.tv-lyrics-panel {
  width: min(860px, 92vw);
}

.tv-lyrics-artist {
  color: var(--tv-text-secondary);
  font-size: 16px;
}

.tv-lyrics-body {
  min-height: 40vh;
  max-height: 58vh;
  overflow-y: auto;
  border-radius: var(--tv-radius-md);
  background: var(--td-bg-color-secondarycontainer, #2a2a2a);
  padding: var(--tv-spacing-md);
}

.tv-lyrics-lines {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tv-lyrics-line {
  font-size: 22px;
  line-height: 1.6;
  color: var(--tv-text-primary);
}

.tv-ktv__progress {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: 4px;
  color: var(--tv-text-secondary);
  font-size: 14px;
  white-space: nowrap;
}

.tv-ktv-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tv-ktv-row {
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: 8px;
}

/* 行主体（信息区，可聚焦：OK=播放/分析；is-analyzed 徽标与聚焦高亮通用） */
.tv-ktv-row__main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 8px;
  background: var(--tv-surface, rgb(255 255 255 / 6%));
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.tv-ktv-row.is-analyzed .tv-ktv-row__title {
  color: var(--tv-text-secondary);
}

/* 行操作区（点歌/播放/歌词），遥控左右可达 */
.tv-ktv-row__ops {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.tv-row-op {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--tv-surface, rgb(255 255 255 / 6%));
  color: var(--tv-text-primary);
  font-size: 14px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.tv-ktv-row__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 16px;
}

/* 视频源徽标：KTV mp4（多音轨+内嵌字幕）与纯音频歌曲区分展示 */
.tv-ktv-row__video-tag {
  display: inline-block;
  margin-left: 8px;
  padding: 1px 8px;
  border-radius: 4px;
  font-size: 12px;
  line-height: 1.6;
  vertical-align: middle;
  color: var(--tv-primary, #1677ff);
  background: rgb(22 119 255 / 12%);
  border: 1px solid rgb(22 119 255 / 35%);
}

.tv-ktv-row__artist {
  width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--tv-text-secondary);
  font-size: 14px;
}

.tv-ktv-row__album {
  width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--tv-text-secondary);
  font-size: 14px;
}

.tv-ktv-row__dur {
  width: 70px;
  text-align: right;
  color: var(--tv-text-secondary);
  font-size: 14px;
}

.tv-ktv-row__status {
  width: 90px;
  text-align: center;
  font-size: 13px;
  padding: 2px 8px;
  border-radius: 4px;
}

.tv-ktv-status--done {
  color: var(--tv-success, #52c41a);
}

.tv-ktv-status--running {
  color: var(--tv-primary, #1677ff);
}

.tv-ktv-status--error {
  color: var(--tv-danger, #f5222d);
}

.tv-ktv-status--queued,
.tv-ktv-status--cancelled {
  color: var(--tv-text-secondary);
}

.tv-ktv-alert {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px;
  border-radius: 10px;
  background: var(--tv-warning-bg, rgb(250 173 20 / 12%));
  border: 1px solid var(--tv-warning, #faad14);
}

.tv-ktv-alert__title {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--tv-warning, #faad14);
  font-size: 16px;
}

.tv-ktv-alert__item {
  color: var(--tv-text-secondary);
  font-size: 14px;
  line-height: 1.6;
}

.tv-ktv-alert__retry {
  align-self: flex-start;
  margin-top: 4px;
}

.tv-ktv-alert__progress {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--tv-primary, #1677ff);
  font-size: 14px;
}

.tv-ktv-alert__error {
  color: var(--tv-danger, #f5222d);
}

.tv-ktv-alert__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* 720p 矮屏：压缩行操作/列表行（tv-theme.less 的全局覆盖受 scoped 特异性限制，需在本文件内生效） */
@media (height <= 800px) {
  .tv-row-op {
    gap: 3px;
    padding: 6px 8px;
    font-size: 16px;
  }

  .tv-ktv-row__main {
    padding: 8px 12px;
  }

  /* 行内固定列宽收缩：720p（内容区约 964px）下避免行整体超出显示范围 */
  .tv-ktv-row__artist {
    width: 110px;
  }

  .tv-ktv-row__album {
    width: 100px;
  }

  .tv-ktv-row__dur {
    width: 56px;
  }

  .tv-ktv-row__status {
    width: 64px;
  }
}
</style>
