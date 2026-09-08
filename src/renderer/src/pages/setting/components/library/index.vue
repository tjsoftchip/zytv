<template>
  <div class="setting-library view-component-container">
    <!-- 本地影视库媒体源管理：目录源持久化（tbl_setting mediaSources），扫描走 /v1/library/scan -->
    <setting-table
      row-key="id"
      :op="operations"
      :data="tableState.list"
      :columns="COLUMNS"
      :pagination="pagination"
      @op-change="handleOperation"
      @page-change="handlePageChange"
      @op-search="handleSearch"
    >
      <template #name="{ row }">
        <t-link theme="primary" @click="handleOperation('edit', row)">{{ row.name }}</t-link>
      </template>
      <template #type="{ row }">
        <t-tag theme="primary" size="small" variant="light-outline">
          {{ row.type === 'local' ? $t('pages.setting.library.typeLocal') : row.type }}
        </t-tag>
      </template>
      <template #path="{ row }">
        <span class="source-path">{{ row.path }}</span>
      </template>
      <template #isActive="{ row }">
        <t-switch v-model="row.isActive" @change="() => handleOperation('enable', [row.id], true)" />
      </template>
      <template #lastScannedAt="{ row }">
        {{ row.lastScannedAt ? formatTime(row.lastScannedAt) : $t('pages.setting.library.neverScanned') }}
      </template>
      <template #op="slotProps">
        <t-space size="small">
          <t-link theme="primary" @click="handleScan(slotProps.row)">{{ $t('common.search') }}</t-link>
          <t-link theme="primary" @click="handleOperation('edit', slotProps.row)">
            {{ $t('common.edit') }}
          </t-link>
          <t-popconfirm
            :content="$t('common.popup.delete')"
            theme="danger"
            @confirm="handleOperation('delete', [slotProps.row.id])"
          >
            <t-link theme="danger">{{ $t('common.delete') }}</t-link>
          </t-popconfirm>
        </t-space>
      </template>
    </setting-table>

    <!-- 添加/编辑媒体源弹窗 -->
    <t-dialog
      v-model:visible="dialogVisible"
      :header="editingId ? $t('common.edit') : $t('common.add')"
      :confirm-btn="{ content: $t('common.confirm'), loading: saving }"
      :cancel-btn="{ content: $t('common.cancel') }"
      @confirm="handleSave"
    >
      <t-form :data="form" label-align="left" layout="vertical">
        <t-form-item :label="$t('pages.setting.library.nameLabel')" required-mark>
          <t-input v-model="form.name" :placeholder="$t('pages.setting.library.nameLabel')" />
        </t-form-item>
        <t-form-item :label="$t('pages.setting.library.pathLabel')" required-mark>
          <t-input v-model="form.path" :placeholder="$t('pages.setting.library.pathLabel')" />
        </t-form-item>
        <p class="source-hint">{{ $t('pages.setting.library.pathHint') }}</p>
      </t-form>
    </t-dialog>
  </div>
</template>
<script setup lang="ts">
import { MessagePlugin } from 'tdesign-vue-next';
import { computed, onActivated, onMounted, reactive, ref } from 'vue';

import {
  addLibrarySource,
  delLibrarySources,
  fetchLibrarySources,
  putLibrarySource,
  scanLibrarySource,
} from '@/api/library';
import SettingTable from '@/components/setting-table/index.vue';
import { t } from '@/locales';

interface ILibrarySourceView {
  id: string;
  name: string;
  type: 'local' | 'smb' | 'nfs' | 'webdav';
  path: string;
  isActive: boolean;
  lastScannedAt?: number;
  createdAt: number;
}

/** 时间戳（ms）→ 本地化时间；未扫描显示占位（模板内处理） */
const formatTime = (ts: number): string => new Date(ts).toLocaleString();

const COLUMNS = computed(() => [
  { type: 'multiple' as const, fixed: 'left' as const, colKey: 'row-select' },
  { title: t('common.name'), align: 'left' as const, colKey: 'name', ellipsis: true },
  { title: t('common.type'), align: 'center' as const, colKey: 'type', width: 120 },
  { title: t('pages.setting.library.colPath'), align: 'left' as const, colKey: 'path', ellipsis: true },
  { title: t('common.status'), align: 'center' as const, colKey: 'isActive' },
  { title: t('pages.setting.library.colScanned'), align: 'center' as const, colKey: 'lastScannedAt', width: 170 },
  { title: t('common.operate'), align: 'center' as const, fixed: 'right' as const, width: 200, colKey: 'op' },
]);

/** 工具栏操作：添加 / 启用 / 禁用 / 删除（行内另有 扫描/编辑） */
const operations = computed(() => [
  { label: t('common.add'), value: 'add' },
  { label: t('common.enable'), value: 'enable' },
  { label: t('common.disable'), value: 'disable' },
  { label: t('common.delete'), value: 'delete' },
]);

const tableState = ref({
  list: [] as ILibrarySourceView[],
  select: [] as Array<string | number>,
});

const pagination = ref({
  defaultPageSize: 20,
  total: 0,
  defaultCurrent: 1,
  pageSize: 20,
  current: 1,
  theme: 'simple',
});

const dialogVisible = ref(false);
const saving = ref(false);
const editingId = ref('');

const form = reactive({ name: '', path: '' });

const fetchList = async (): Promise<void> => {
  try {
    // apiRequest 已解包 {code,msg,data} → data 本体为媒体源数组
    const resp: unknown = await fetchLibrarySources();
    const list = Array.isArray(resp) ? (resp as ILibrarySourceView[]) : [];
    tableState.value.list = list.map((s) => ({ ...s }));
    pagination.value.total = list.length;
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

/** 统一操作分发（对齐影视/音乐源管理页）：type ∈ add/edit/enable/disable/delete */
const handleOperation = async (type: string, payload: unknown, _silent?: boolean): Promise<void> => {
  const ids = (Array.isArray(payload) ? payload : payload ? [payload] : []) as string[];
  try {
    if (type === 'add') {
      editingId.value = '';
      form.name = '';
      form.path = '';
      dialogVisible.value = true;
      return;
    }
    if (type === 'edit') {
      const row = payload as ILibrarySourceView;
      if (row?.id) {
        editingId.value = row.id;
        form.name = row.name;
        form.path = row.path;
        dialogVisible.value = true;
      }
      return;
    }
    if (!ids.length) return;
    if (type === 'enable' || type === 'disable') {
      for (const id of ids) {
        await putLibrarySource(id, { isActive: type === 'enable' });
      }
      MessagePlugin.success(t('common.success'));
      await fetchList();
      return;
    }
    if (type === 'delete') {
      await delLibrarySources(ids);
      MessagePlugin.success(t('common.success'));
      await fetchList();
    }
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

/** 行内扫描：以该源为扫描对象（sourceId → /v1/library/scan），完成后回显统计 */
const handleScan = async (row: ILibrarySourceView): Promise<void> => {
  try {
    const resp: any = await scanLibrarySource(row.id, false);
    const total = Number(resp?.total ?? 0);
    const scraped = Number(resp?.scraped ?? 0);
    const failed = Number(resp?.failed ?? 0);
    MessagePlugin.success(t('pages.setting.library.scanOk', [total, scraped, failed]));
    await fetchList();
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

const handleSave = async (): Promise<void> => {
  if (!form.name.trim() || !form.path.trim()) {
    MessagePlugin.warning(t('common.requiredHint') || '请输入完整信息');
    return;
  }
  saving.value = true;
  try {
    if (editingId.value) {
      await putLibrarySource(editingId.value, { name: form.name.trim(), path: form.path.trim() });
    } else {
      await addLibrarySource({ name: form.name.trim(), type: 'local', path: form.path.trim(), isActive: true });
    }
    MessagePlugin.success(t('common.success'));
    dialogVisible.value = false;
    await fetchList();
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    saving.value = false;
  }
};

const handlePageChange = (curr: { current: number; pageSize: number }): void => {
  pagination.value.current = curr.current;
  pagination.value.pageSize = curr.pageSize;
};

const handleSearch = (text: string): void => {
  void text;
};

onMounted(() => fetchList());
onActivated(() => fetchList());
</script>
<style lang="less" scoped>
.setting-library {
  padding: 0 0 var(--td-comp-paddingTB-s) 0;
  overflow-y: auto;

  .source-path {
    color: var(--td-text-color-secondary);
    font-size: 12px;
  }

  .source-hint {
    margin: 0;
    color: var(--td-text-color-placeholder);
    font-size: 12px;
    line-height: 1.6;
  }
}
</style>
