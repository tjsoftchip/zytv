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
        <div
          v-for="(song, idx) in items"
          :key="song.id"
          v-focusable="{ id: `item-${idx}` }"
          class="tv-ktv-row"
          :class="[{ 'is-analyzed': isAnalyzed(song) }]"
          @click="handleRow(song)"
        >
          <div class="tv-ktv-row__title">{{ song.title || song.name }}</div>
          <div class="tv-ktv-row__artist">{{ song.artist || 'Unknown Artist' }}</div>
          <div class="tv-ktv-row__dur">{{ formatDuration(song.durationSecs) }}</div>
          <div class="tv-ktv-row__status" :class="`tv-ktv-status--${statusOf(song)}`">{{ statusLabel(song) }}</div>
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
  fetchKtvReadiness,
  fetchKtvSongs,
  ktvAnalyze,
  ktvCancelAnalysis,
  ktvEnvInit,
  ktvScan,
} from '@/api/ktv';
import { focusTo } from '@/tv/keymap';
import { useTvOverlay } from '@/tv/useTvOverlay';
import { bridge } from '@/utils/bridge';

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

const PAGE_SIZE = 30;

/** 当前遥控焦点所在行索引（item-N），用于轮询刷新后原位恢复，避免焦点被拉回首行 */
const focusedRowIndex = (): number | null => {
  const focused = document.querySelector('.tv-focused');
  if (!focused) return null;
  const id = focused.getAttribute('data-focus-id') ?? '';
  const m = /^item-(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
};

const fetchTable = async (opts?: { preserveFocus?: boolean }): Promise<void> => {
  loading.value = true;
  const prevRow = focusedRowIndex();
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
      error: item.error ?? '',
    }));
    total.value = Number(resp?.total) || 0;
    pagecount.value = Math.max(1, Math.ceil(total.value / PAGE_SIZE));
    requestAnimationFrame(() => {
      // 轮询刷新：焦点仍在原行（行数未变或仍在范围内）→ 原位恢复；
      // 否则（首次进入/翻页/扫描后/行数缩减越界）回落首行或目录按钮
      if (opts?.preserveFocus && prevRow != null && prevRow < items.value.length) {
        focusTo(`item-${prevRow}`);
        return;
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
        // 状态有变化时刷新列表（分析完成/失败后徽标要更新）。
        // preserveFocus：轮询刷新不把遥控焦点拉回首行，用户停留在顶部工具栏/任意行
        // 操作（目录选择/扫描/初始化等）时不被 3s 轮询打断。
        fetchTable({ preserveFocus: true });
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
  gap: 12px;
  padding: 10px 14px;
  border-radius: 8px;
  background: var(--tv-surface, rgba(255, 255, 255, 0.06));
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.tv-ktv-row.is-analyzed .tv-ktv-row__title {
  color: var(--tv-text-secondary);
}

.tv-ktv-row__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 16px;
}

.tv-ktv-row__artist {
  width: 180px;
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
  background: var(--tv-warning-bg, rgba(250, 173, 20, 0.12));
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
</style>
