<template>
  <div class="ktv view-container">
    <div class="content">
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
            :pagination="pagination"
            :hover="true"
            row-key="id"
            :selectable="true"
            @page-change="onPageChange"
          >
            <template #title="{ row }">
              <span class="song-title">{{ row.title }}</span>
            </template>
            <template #artist="{ row }">
              <span class="song-artist">{{ row.artist }}</span>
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
              <t-button variant="text" theme="primary" :disabled="!row.isAnalyzed" @click="playSong(row)">
                {{ t('pages.ktv.play') }}
              </t-button>
            </template>
          </t-table>
        </div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { isArray } from '@shared/modules/validate';
import { FolderIcon, SearchIcon } from 'tdesign-icons-vue-next';
import { MessagePlugin } from 'tdesign-vue-next';
import { computed, onActivated, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { fetchKtvAnalysisStatus, fetchKtvSongs, ktvAnalyze, ktvCancelAnalysis, ktvScan } from '@/api/ktv';
import { t } from '@/locales';
import { bridge } from '@/utils/bridge';

const router = useRouter();

const active = ref({
  dir: '',
  scanning: false,
  loading: false,
  analyzing: false,
});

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
  { colKey: 'title', title: t('common.title') || 'Title', width: 240 },
  { colKey: 'artist', title: 'Artist', width: 160 },
  { colKey: 'album', title: 'Album', width: 160 },
  { colKey: 'durationSecs', title: 'Duration', width: 100, align: 'center' },
  { colKey: 'isAnalyzed', title: 'Status', width: 110, align: 'center' },
  { colKey: 'error', title: 'Error', width: 200 },
  { colKey: 'operation', title: '', width: 90, align: 'center' },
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

onMounted(() => {
  fetchTable();
  pollAnalysis();
});

onActivated(() => {
  fetchTable();
  pollAnalysis();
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

const pollAnalysis = () => {
  if (pollTimer) return;
  pollTimer = setInterval(async () => {
    try {
      const resp = await fetchKtvAnalysisStatus();
      if (resp) {
        analysis.value = resp;
        // 状态变化时刷新列表
        if (resp.running || resp.pending) fetchTable();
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

const onPageChange = (pageInfo: any) => {
  pagination.value.current = pageInfo.current;
  pagination.value.pageSize = pageInfo.pageSize;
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

const playSong = (row: any) => {
  router.push({
    path: '/ktv/player',
    query: { hash: row.id, title: row.title },
  });
};
</script>
<style scoped>
.ktv {
  padding: 16px;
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

.song-title {
  font-weight: 500;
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
