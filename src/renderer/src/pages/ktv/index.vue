<template>
  <div class="ktv view-container">
    <div class="content">
      <!-- 首次使用：分析环境未就绪提示条 -->
      <t-alert
        v-if="readinessChecked && !readiness.ready"
        theme="warning"
        :message="t('pages.ktv.envNotReady')"
        class="readiness-alert"
      >
        <template #default>
          <ul class="readiness-list">
            <li v-for="check in unreadyChecks" :key="check.key">{{ t(check.hintKey) }}</li>
          </ul>
          <div v-if="envInit.running" class="readiness-progress">
            <t-progress
              :percentage="envInit.pct"
              :label="`${t('pages.ktv.envInitProgress')} ${envInit.pct}%`"
              status="active"
            />
          </div>
          <div v-if="envInit.error" class="readiness-error">{{ envInit.error }}</div>
          <div class="readiness-actions">
            <t-button
              v-if="!envInit.running && hasFixableGap"
              size="small"
              theme="primary"
              :loading="envInit.running"
              @click="handleEnvInit"
            >
              {{ t('pages.ktv.envInit') }}
            </t-button>
            <t-button size="small" variant="outline" @click="checkReadiness">
              {{ t('pages.ktv.retryInit') }}
            </t-button>
          </div>
        </template>
      </t-alert>

      <div class="header">
        <div class="left-op-container">
          <t-input
            v-model="active.dir"
            class="dir-input"
            :placeholder="t('pages.ktv.dirPlaceholder')"
            @enter="handleScan"
          >
            <template #suffix-icon>
              <folder-icon @click="handleSelectDir" />
            </template>
          </t-input>
          <t-button :loading="active.scanning" :disabled="!active.dir" @click="handleScan">
            {{ t('pages.ktv.scan') }}
          </t-button>
          <t-button
            variant="outline"
            :loading="active.analyzing"
            :disabled="!selectedIds.length"
            @click="handleAnalyze"
          >
            {{ t('pages.ktv.analyze') }}
          </t-button>
          <t-button variant="outline" @click="handleAnalyzeAll">{{ t('pages.ktv.analyzeAll') }}</t-button>
          <t-button variant="outline" theme="danger" @click="handleCancelAll">
            {{ t('pages.ktv.cancelAll') }}
          </t-button>
          <t-button variant="outline" @click="handleOpenArtifactsDir">
            <template #icon><folder-icon /></template>
            {{ t('pages.ktv.openArtifactsDir') }}
          </t-button>
        </div>
        <div class="right-op-container">
          <t-input
            v-model="searchValue"
            class="search-input"
            :placeholder="t('pages.ktv.search')"
            @enter="handleSearch"
          >
            <template #suffix-icon><search-icon /></template>
          </t-input>
        </div>
      </div>

      <!-- 分析进度条 -->
      <div v-if="analysis.running || analysis.pending" class="analysis-bar">
        <span class="analysis-label">{{ t('pages.ktv.analysisProgress') }}</span>
        <t-progress :percentage="analysisPct" :label="analysisLabel" status="active" class="analysis-progress" />
      </div>

      <div id="back-top" class="container">
        <div class="content-wrapper">
          <t-table
            v-model:selected-row-keys="selectedIds"
            :data="songList"
            :columns="columns"
            :loading="active.loading"
            :hover="true"
            row-key="id"
            :selectable="true"
          >
            <template #title="{ row }">
              <span class="song-title">{{ row.title }}</span>
            </template>
            <template #artist="{ row }">
              <span class="song-artist">{{ displayArtist(row.artist) }}</span>
            </template>
            <template #album="{ row }">
              <span class="song-album">{{ displayAlbum(row.album) }}</span>
            </template>
            <template #durationSecs="{ row }">
              <span class="song-duration">{{ formatDuration(row.durationSecs) }}</span>
            </template>
            <template #isAnalyzed="{ row }">
              <t-tag :theme="analyzedTagTheme(row)" variant="light">
                {{ analyzedLabel(row) }}
              </t-tag>
            </template>
            <template #error="{ row }">
              <span v-if="row.error" class="song-error" :title="row.error">{{ row.error }}</span>
            </template>
            <template #operation="{ row }">
              <span class="row-ops">
                <t-button variant="text" :disabled="!row.isAnalyzed" @click="enqueueSong(row)">
                  {{ t('pages.ktv.enqueue') }}
                </t-button>
                <t-button variant="text" theme="primary" :disabled="!row.isAnalyzed" @click="playSong(row)">
                  {{ t('pages.ktv.play') }}
                </t-button>
                <t-button variant="text" @click="openLyricsEditor(row)">{{ t('pages.ktv.lyrics') }}</t-button>
                <t-button
                  variant="text"
                  theme="danger"
                  :disabled="!row.isAnalyzed"
                  title="清空该曲分析产物（保留源音频与下载歌词），随后可重新分析"
                  @click="handleReanalyze(row)"
                >
                  {{ t('pages.ktv.reanalyze') }}
                </t-button>
              </span>
            </template>
          </t-table>
          <!-- 数量选择菜单独立放表格下方（与表头分离，杜绝窗口缩放时与列标题重叠覆盖） -->
          <div class="table-footer">
            <t-select
              v-model="pagination.pageSize"
              class="page-size-select"
              :options="pageSizeOptions"
              @change="handlePageSizeChange"
            />
            <span class="page-total">{{ t('pages.ktv.pageTotal', { total: pagination.total }) }}</span>
            <div class="page-pager">
              <t-button
                variant="text"
                size="small"
                :disabled="pagination.current <= 1"
                @click="handleGoPage(pagination.current - 1)"
              >
                ‹
              </t-button>
              <span class="page-current">{{ pagination.current }}</span>
              <t-button
                variant="text"
                size="small"
                :disabled="pagination.current >= Math.ceil(pagination.total / pagination.pageSize)"
                @click="handleGoPage(pagination.current + 1)"
              >
                ›
              </t-button>
            </div>
          </div>

          <!-- 歌词编辑/搜索弹窗 -->
          <t-dialog
            v-model:visible="lyricsDialog.visible"
            :header="lyricsDialog.title"
            width="680px"
            :confirm-btn="lyricsDialog.saving ? t('common.loading') : t('common.save')"
            :cancel-btn="t('common.cancel')"
            @confirm="saveLyrics"
          >
            <div class="lyrics-editor">
              <div class="lyrics-editor__toolbar">
                <t-button size="small" variant="outline" :loading="lyricsDialog.searching" @click="searchLrclib">
                  {{ t('pages.ktv.searchLrclib') }}
                </t-button>
                <span v-if="lyricsDialog.hint" class="lyrics-editor__hint">{{ lyricsDialog.hint }}</span>
              </div>
              <div v-if="lyricsDialog.candidates.length" class="lyrics-editor__candidates">
                <div
                  v-for="(cand, idx) in lyricsDialog.candidates"
                  :key="idx"
                  class="lyrics-candidate"
                  :class="[{ 'is-active': lyricsDialog.activeCandidate === idx }]"
                  @click="pickCandidate(idx)"
                >
                  <span class="lyrics-candidate__title">{{ cand.track_name }}</span>
                  <span class="lyrics-candidate__artist">{{ cand.artist_name }}</span>
                  <span class="lyrics-candidate__meta"> {{ cand.album_name }} · {{ cand.duration_secs }}s </span>
                </div>
              </div>
              <t-textarea
                v-model="lyricsDialog.text"
                :placeholder="t('pages.ktv.lyricsPlaceholder')"
                :autosize="{ minRows: 10, maxRows: 18 }"
              />
            </div>
          </t-dialog>
        </div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { isArray } from '@shared/modules/validate';
import { FolderIcon, SearchIcon } from 'tdesign-icons-vue-next';
import { DialogPlugin, MessagePlugin } from 'tdesign-vue-next';
import { computed, onActivated, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import {
  clearKtvArtifacts,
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
  saveKtvLyrics,
  searchKtvLyrics,
} from '@/api/ktv';
import { t } from '@/locales';
import { getKtvQueueStore } from '@/store/modules/ktvQueue';
import { bridge } from '@/utils/bridge';

const router = useRouter();

const active = ref({
  dir: '',
  scanning: false,
  loading: false,
  analyzing: false,
});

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
  } catch (error) {
    console.error('Failed to start KTV env init:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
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
        if (resp.error) {
          MessagePlugin.error(resp.error);
        } else if (resp.stage === 'done') {
          MessagePlugin.success(t('pages.ktv.envInitDone'));
        }
      }
    } catch {
      // 轮询失败静默，等待下次
    }
  }, 2_000);
};

const checkReadiness = async () => {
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

const songList = ref<Array<any>>([]);
const selectedIds = ref<Array<string>>([]);
const searchValue = ref('');
const pagination = ref({
  total: 0,
  pageSize: 30,
  current: 1,
});

const analysis = ref<{ running: boolean; pending: boolean; items: Array<any> }>({
  running: false,
  pending: false,
  items: [],
});

const columns = [
  // 文本列使用 minWidth（不固定 width）：窗口加宽时列自动伸展填满表格，
  // 收窄到 minWidth 总和以内时表格出现横向滚动（行内放不下才滚动）；
  // ellipsis 保证超长内容不撑破行高。
  { colKey: 'title', title: t('pages.ktv.colTitle'), minWidth: 220, ellipsis: true },
  { colKey: 'artist', title: t('pages.ktv.colArtist'), minWidth: 140, ellipsis: true },
  { colKey: 'album', title: t('pages.ktv.colAlbum'), minWidth: 140, ellipsis: true },
  { colKey: 'durationSecs', title: t('pages.ktv.colDuration'), width: 100, align: 'center' },
  { colKey: 'isAnalyzed', title: t('pages.ktv.colStatus'), width: 110, align: 'center' },
  { colKey: 'error', title: t('pages.ktv.colError'), minWidth: 180, ellipsis: true },
  // fixed: 'right' —— 窄窗口下操作列固定不随横向滚动移出视口，保证播放/歌词按钮可达
  { colKey: 'operation', title: '', width: 200, align: 'center', fixed: 'right' },
];

const analysisPct = computed(() => {
  const running = analysis.value.items.find((item) => item.status === 'running');
  if (running) return running.pct;
  if (analysis.value.items.length === 0) return 0;
  const total = analysis.value.items.reduce((acc, item) => acc + item.pct, 0);
  return Math.round(total / analysis.value.items.length);
});

const analysisLabel = computed(() => {
  const running = analysis.value.items.find((item) => item.status === 'running');
  return running ? `${running.msg || t('pages.ktv.analyzing')} ${running.pct}%` : '';
});

const analyzedLabel = (row: any): string => {
  if (row.error) return t('pages.ktv.statusError');
  return row.isAnalyzed ? t('pages.ktv.statusDone') : t('pages.ktv.statusQueued');
};

const analyzedTagTheme = (row: any): 'success' | 'danger' | 'default' => {
  if (row.error) return 'danger';
  return row.isAnalyzed ? 'success' : 'default';
};

/** 歌手列兜底：DB 默认 'Unknown Artist'（无 ID3 标签的本地文件）→ 显示"未知"占位 */
const displayArtist = (artist?: string | null): string => {
  const v = String(artist ?? '').trim();
  return !v || v === 'Unknown Artist' || v === 'unknown' ? t('common.unknown') : v;
};

/** 专辑列兜底：无专辑信息显示短横占位 */
const displayAlbum = (album?: string | null): string => {
  const v = String(album ?? '').trim();
  return v || '—';
};

/** 时长列：秒 → mm:ss（DB 未探测到时为 0 → 显示 --:-- 占位） */
const formatDuration = (secs?: number | null): string => {
  const n = Math.round(Number(secs) || 0);
  if (n <= 0) return '--:--';
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

onMounted(() => {
  fetchTable();
  pollAnalysis();
  checkReadiness();
});

onActivated(() => {
  fetchTable();
  pollAnalysis();
});

onBeforeUnmount(() => {
  stopEnvInitPoll();
});

const fetchTable = async () => {
  try {
    active.value.loading = true;
    const resp = await fetchKtvSongs({
      pageNum: pagination.value.current,
      pageSize: pagination.value.pageSize,
      kw: searchValue.value,
    });

    if (isArray(resp?.list)) songList.value = resp.list;
    if (resp?.total) pagination.value.total = resp.total;
  } catch (error) {
    console.error('Failed to fetch KTV songs:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    active.value.loading = false;
  }
};

let pollTimer: ReturnType<typeof setInterval> | null = null;
/** 上一轮是否处于"有任务"状态（用于捕捉 忙→空闲 转折点，分析完成/失败时刷新列表） */
let lastBusy = false;

const pollAnalysis = () => {
  if (pollTimer) return;
  pollTimer = setInterval(async () => {
    try {
      const resp = await fetchKtvAnalysisStatus();
      if (resp) {
        analysis.value = resp;
        const busy = !!(resp.running || resp.pending);
        // 任务运行中持续刷新进度；刚完成/失败（busy→idle）时也刷新一次列表，
        // 否则 isAnalyzed/error 徽标会停留在"未分析"直到手动刷新
        if (busy || lastBusy) fetchTable();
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

onMounted(() => pollAnalysis());
onActivated(() => pollAnalysis());

const handleSelectDir = async () => {
  const dir = await bridge.selectFolderDialog({});
  if (dir) active.value.dir = dir;
};

const handleScan = async () => {
  if (!active.value.dir) {
    MessagePlugin.warning(t('pages.ktv.scanRequire'));
    return;
  }

  try {
    active.value.scanning = true;
    const resp = await ktvScan({ dir: active.value.dir });
    MessagePlugin.success(`${t('pages.ktv.scanDone')}: ${resp?.added ?? 0}`);
    await fetchTable();
  } catch (error) {
    console.error('Failed to scan KTV dir:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    active.value.scanning = false;
  }
};

const handleSearch = () => {
  pagination.value.current = 1;
  fetchTable();
};

/** 每页条数选项（独立分页条，避免内置分页下拉与表头重叠） */
const pageSizeOptions = computed(() => [20, 30, 50, 100].map((n) => ({ label: `${n}`, value: n })));

/** 分页条：切换每页条数 → 回到第一页 */
const handlePageSizeChange = () => {
  pagination.value.current = 1;
  fetchTable();
};

/** 分页条：前往指定页 */
const handleGoPage = (page: number) => {
  if (page < 1) return;
  const maxPage = Math.max(1, Math.ceil(pagination.value.total / pagination.value.pageSize));
  if (page > maxPage) return;
  pagination.value.current = page;
  fetchTable();
};

const handleAnalyze = async () => {
  if (!selectedIds.value.length) {
    MessagePlugin.warning(t('pages.ktv.analyzeRequire'));
    return;
  }

  try {
    active.value.analyzing = true;
    await ktvAnalyze({ hashes: selectedIds.value });
    MessagePlugin.success(t('pages.ktv.analyze'));
    await fetchTable();
  } catch (error) {
    console.error('Failed to analyze:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    active.value.analyzing = false;
  }
};

const handleAnalyzeAll = async () => {
  try {
    active.value.analyzing = true;
    await ktvAnalyze({ all: true });
    MessagePlugin.success(t('pages.ktv.analyzeAll'));
    await fetchTable();
  } catch (error) {
    console.error('Failed to analyze all:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    active.value.analyzing = false;
  }
};

const handleCancelAll = async () => {
  try {
    await ktvCancelAnalysis({ all: true });
    MessagePlugin.success(t('common.success'));
  } catch (error) {
    console.error('Failed to cancel analysis:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

/** 打开当前 KTV 产物/歌词保存目录（便于用户手动定位/删除 {hash} 前缀的分析产物） */
const handleOpenArtifactsDir = async () => {
  try {
    const resp = await fetchKtvConfig();
    const dir = resp?.dir;
    if (!dir) {
      MessagePlugin.warning(t('pages.ktv.analyzeRequire'));
      return;
    }
    await bridge.openPath(dir);
  } catch (error) {
    console.error('Failed to open artifacts dir:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

/** 重新分析单曲：先清空该曲分析产物（保留源音频与下载歌词），再入队分析 */
const handleReanalyze = (row: any) => {
  if (!row?.id) return;
  const dialog = DialogPlugin({
    header: t('pages.ktv.reanalyze'),
    body: t('pages.ktv.reanalyzeConfirm', { title: row.title || row.id }),
    width: '380px',
    confirmBtn: t('common.confirm'),
    cancelBtn: t('common.cancel'),
    placement: 'center',
    closeBtn: '',
    onConfirm: async () => {
      try {
        await clearKtvArtifacts(row.id);
        await ktvAnalyze({ hashes: [row.id] });
        MessagePlugin.success(t('pages.ktv.reanalyzeDone'));
        await fetchTable();
      } catch (error) {
        console.error('Failed to reanalyze:', error);
        MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
      } finally {
        dialog.hide();
      }
    },
    onClose: () => dialog.hide(),
  });
};

const playSong = (row: any) => {
  // 立即播放：把当前曲作为队首（当前播放项），跳播放页
  getKtvQueueStore().play(row.id, { title: row.title, artist: row.artist });
  router.push({
    path: '/ktv/player',
    query: { hash: row.id, title: row.title },
  });
};

/** 点歌：加入播放队列（不打断当前播放），有提示 */
const enqueueSong = (row: any): void => {
  const queueStore = getKtvQueueStore();
  const pos = queueStore.enqueue({ hash: row.id, title: row.title, artist: row.artist });
  MessagePlugin.success(`${t('pages.ktv.enqueued')} #${pos + 1}`);
};

// ─── 歌词编辑/搜索（LRCLIB） ──────────────────────────────────────────────
interface ILrclibCandidate {
  track_name: string;
  artist_name: string;
  album_name: string;
  duration_secs: number;
  lines: string[];
  synced_lyrics?: string | null;
}

const lyricsDialog = ref<{
  visible: boolean;
  saving: boolean;
  searching: boolean;
  hash: string;
  title: string;
  text: string;
  hint: string;
  candidates: ILrclibCandidate[];
  activeCandidate: number;
  /** 当前选中候选的 synced LRC（[mm:ss] 行级时间轴，保存时随歌词提交，播放页据此滚动） */
  pickedSynced: string | null;
}>({
  visible: false,
  saving: false,
  searching: false,
  hash: '',
  title: '',
  text: '',
  hint: '',
  candidates: [],
  activeCandidate: -1,
  pickedSynced: null,
});

const openLyricsEditor = async (row: any) => {
  lyricsDialog.value = {
    ...lyricsDialog.value,
    visible: true,
    saving: false,
    searching: false,
    hash: row.id ?? '',
    title: row.title || t('pages.ktv.lyrics'),
    text: '',
    hint: '',
    candidates: [],
    activeCandidate: -1,
    pickedSynced: null,
  };
  try {
    const resp = await fetchKtvLyrics(row.id);
    if (isArray(resp?.lines)) lyricsDialog.value.text = resp.lines.join('\n');
  } catch {
    // 无已存歌词：留空编辑
  }
};

const searchLrclib = async () => {
  if (!lyricsDialog.value.hash) return;
  lyricsDialog.value.searching = true;
  lyricsDialog.value.hint = '';
  try {
    const resp = await searchKtvLyrics({ hash: lyricsDialog.value.hash });
    const list = isArray(resp?.list) ? resp.list : [];
    lyricsDialog.value.candidates = list;
    if (list.length === 0) lyricsDialog.value.hint = t('pages.ktv.lyricsNoResult');
  } catch {
    lyricsDialog.value.hint = t('pages.ktv.lyricsSearchFailed');
  } finally {
    lyricsDialog.value.searching = false;
  }
};

const pickCandidate = (idx: number) => {
  const cand = lyricsDialog.value.candidates[idx];
  if (!cand) return;
  lyricsDialog.value.activeCandidate = idx;
  const lines = isArray(cand.lines) ? cand.lines : [];
  if (lines.length > 0) lyricsDialog.value.text = lines.join('\n');
  // 记住候选的 LRC 时间轴（[mm:ss] 行），保存时随歌词入库供播放页滚动；
  // 手动编辑文本会覆盖 LRC，故仅"选中即存"时携带
  lyricsDialog.value.pickedSynced = typeof cand.synced_lyrics === 'string' ? cand.synced_lyrics : null;
};

const saveLyrics = async () => {
  const hash = lyricsDialog.value.hash;
  if (!hash) return;
  lyricsDialog.value.saving = true;
  try {
    const lines = lyricsDialog.value.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l !== '');
    const synced = lyricsDialog.value.pickedSynced;
    await saveKtvLyrics({ hash, lines, synced });
    MessagePlugin.success(`${t('common.success')}: ${lines.length} 行`);
    lyricsDialog.value.visible = false;
  } catch (error) {
    console.error('Failed to save lyrics:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    lyricsDialog.value.saving = false;
  }
};
</script>
<style scoped>
.ktv {
  padding: 16px;
  height: 100%;
  width: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.content {
  flex: 1;
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 表格滚动容器：非最大化窗口下内容超高时可滚动，保证操作列（播放/歌词）可达 */
.container {
  flex: 1;
  height: 100%;
  width: 100%;
  overflow: auto;
  padding: 0 4px 8px 0;
}

.content-wrapper {
  width: 100%;
  min-height: 100%;
}

.readiness-alert {
  margin-bottom: 12px;
}

.readiness-list {
  margin: 4px 0 8px;
  padding-left: 18px;
  line-height: 1.8;
}

.readiness-progress {
  margin: 4px 0 8px;
}

.readiness-error {
  margin: 4px 0 8px;
  color: var(--td-error-color, #d54941);
  font-size: 12px;
  line-height: 1.6;
}

.readiness-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  gap: 8px;
}

.left-op-container {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
}

.right-op-container {
  width: 240px;
}

.dir-input {
  width: 360px;
}

.search-input {
  width: 100%;
}

.analysis-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.analysis-label {
  white-space: nowrap;
  color: var(--td-text-color-secondary);
  font-size: 13px;
}

.analysis-progress {
  flex: 1;
}

.lyrics-editor {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.lyrics-editor__toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
}

.lyrics-editor__hint {
  font-size: 13px;
  color: var(--td-text-color-placeholder);
}

.lyrics-editor__candidates {
  max-height: 180px;
  overflow-y: auto;
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-small);
}

.lyrics-candidate {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  cursor: pointer;

  &:hover,
  &.is-active {
    background: var(--td-brand-color-light);
  }

  .lyrics-candidate__title {
    font-weight: 500;
    min-width: 120px;
  }

  .lyrics-candidate__artist {
    color: var(--td-text-color-secondary);
    min-width: 90px;
  }

  .lyrics-candidate__meta {
    font-size: 12px;
    color: var(--td-text-color-placeholder);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.song-title {
  font-weight: 500;
}

/* 歌手/专辑/时长列兜底样式（含未知占位显示，避免无数据时整列发虚） */
.song-artist,
.song-album,
.song-duration {
  color: var(--td-text-color-secondary);
}

.song-artist,
.song-album {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 点歌/播放/歌词三按钮强制单行：窄窗口也不换行 */
.row-ops {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 0;
  white-space: nowrap;

  :deep(.t-button) {
    padding-left: 8px;
    padding-right: 8px;
  }
}

/* 表格下方独立分页条：数量选择下拉与表头分离，窗口缩放时不与列标题重叠 */
.table-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding: 8px 0 0;
  flex-wrap: wrap;
}

.page-size-select {
  width: 96px;
}

.page-total {
  color: var(--td-text-color-secondary);
  font-size: 13px;
  white-space: nowrap;
}

.page-pager {
  display: flex;
  align-items: center;
  gap: 4px;
}

.page-current {
  min-width: 24px;
  text-align: center;
  font-size: 13px;
  color: var(--td-text-color-primary);
}

.song-artist {
  color: var(--td-text-color-secondary);
}

.song-error {
  color: var(--td-error-color);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
