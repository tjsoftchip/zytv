<template>
  <div class="setting-music view-component-container">
    <!-- 音乐源管理：与影视"源管理"页同版式（数据导入在"数据配置"完成，此处做导入数据的管理） -->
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
      <template #isActive="{ row }">
        <t-switch v-model="row.isActive" @change="() => handleOperation('enable', [row.id], true)" />
      </template>
      <template #type="{ row }">
        <t-tag
          :theme="row.type === 'musicfree' ? 'primary' : row.type === 'userApi' ? 'success' : 'warning'"
          size="small"
          variant="light-outline"
        >
          {{
            row.type === 'musicfree'
              ? $t('pages.setting.music.typeMusicFree')
              : row.type === 'userApi'
                ? $t('pages.setting.music.typeUserApi')
                : $t('pages.setting.music.typeHttp')
          }}
        </t-tag>
      </template>
      <template #op="slotProps">
        <t-space size="small">
          <t-link theme="primary" @click="handleOperation('check', [slotProps.row.id])">
            {{ $t('common.check') }}
            <template v-if="slotProps.row.check" #prefix-icon>
              <loading-icon />
            </template>
          </t-link>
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

    <!-- 添加/编辑自定义源弹窗（musicfree 插件 / userApi 脚本 / http 接口） -->
    <t-dialog
      v-model:visible="dialogVisible"
      :header="editingId ? $t('common.edit') : $t('common.add')"
      :confirm-btn="{ content: $t('common.confirm'), loading: saving }"
      :cancel-btn="{ content: $t('common.cancel') }"
      @confirm="handleSave"
    >
      <t-form :data="form" label-align="left" layout="vertical">
        <t-form-item :label="$t('pages.setting.music.nameLabel')" required-mark>
          <t-input v-model="form.name" :placeholder="$t('pages.setting.music.nameLabel')" />
        </t-form-item>
        <t-form-item :label="$t('pages.setting.music.typeLabel')" required-mark>
          <t-radio-group v-model="form.type" variant="default-filled">
            <t-radio-button value="musicfree">{{ $t('pages.setting.music.typeMusicFree') }}</t-radio-button>
            <t-radio-button value="userApi">{{ $t('pages.setting.music.typeUserApi') }}</t-radio-button>
            <t-radio-button value="http">{{ $t('pages.setting.music.typeHttp') }}</t-radio-button>
          </t-radio-group>
        </t-form-item>
        <t-form-item :label="$t('pages.setting.music.apiLabel')" required-mark>
          <t-input v-model="form.api" placeholder="https://…" />
        </t-form-item>
      </t-form>
    </t-dialog>
  </div>
</template>
<script setup lang="ts">
import { LoadingIcon } from 'tdesign-icons-vue-next';
import { MessagePlugin } from 'tdesign-vue-next';
import { computed, onActivated, onMounted, reactive, ref } from 'vue';

import { addMusicSource, checkMusicSource, deleteMusicSource, fetchMusicSources, putMusicSource } from '@/api/music';
import SettingTable from '@/components/setting-table/index.vue';
import { t } from '@/locales';

interface ICustomSourceView {
  id: string;
  name: string;
  type: 'musicfree' | 'userApi' | 'http';
  api: string;
  isActive: boolean;
  createdAt: number;
  check?: boolean;
}

const COLUMNS = computed(() => [
  { type: 'multiple' as const, fixed: 'left' as const, colKey: 'row-select' },
  { title: t('common.name'), align: 'left' as const, colKey: 'name', ellipsis: true },
  { title: t('common.type'), align: 'center' as const, colKey: 'type', width: 150 },
  { title: t('common.status'), align: 'center' as const, colKey: 'isActive' },
  { title: t('common.operate'), align: 'center' as const, fixed: 'right' as const, width: 210, colKey: 'op' },
]);

/** 工具栏操作：添加 / 启用 / 禁用 / 删除 / 检查（对齐影视源管理页，去掉视频的"默认"） */
const operations = computed(() => [
  { label: t('common.add'), value: 'add' },
  { label: t('common.enable'), value: 'enable' },
  { label: t('common.disable'), value: 'disable' },
  { label: t('common.delete'), value: 'delete' },
  { label: t('common.check'), value: 'check' },
]);

const tableState = ref({
  list: [] as ICustomSourceView[],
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

const form = reactive({ name: '', type: 'userApi' as 'musicfree' | 'userApi' | 'http', api: '' });

const fetchList = async (): Promise<void> => {
  try {
    // apiRequest 已解包 {code,msg,data} → data 本体即 { builtin, custom }
    const resp: any = await fetchMusicSources();
    const custom = Array.isArray(resp?.custom) ? resp.custom : [];
    tableState.value.list = custom.map((s: ICustomSourceView) => ({ ...s, check: false }));
    pagination.value.total = custom.length;
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

/** 统一操作分发（对齐影视源管理页 handleOperation）：type ∈ add/enable/disable/delete/check/edit */
const handleOperation = async (type: string, payload: unknown, _silent?: boolean): Promise<void> => {
  const ids = (Array.isArray(payload) ? payload : payload ? [payload] : []) as string[];
  try {
    if (type === 'add') {
      editingId.value = '';
      form.name = '';
      form.type = 'userApi';
      form.api = '';
      dialogVisible.value = true;
      return;
    }
    if (type === 'edit') {
      const row = payload as ICustomSourceView;
      if (row?.id) {
        editingId.value = row.id;
        form.name = row.name;
        form.type = row.type;
        form.api = row.api;
        dialogVisible.value = true;
      }
      return;
    }
    if (!ids.length) return;
    if (type === 'check') {
      // 逐源健康检查（无效自动停用），检查期间行内图标 loading
      for (const id of ids) {
        const target = tableState.value.list.find((s) => s.id === id);
        if (!target) continue;
        target.check = true;
        try {
          const resp: any = await checkMusicSource(id, true);
          const first = Array.isArray(resp) ? resp[0] : null;
          if (first?.ok) MessagePlugin.success(`${t('pages.setting.music.checkOk')}: ${target.name}`);
          else MessagePlugin.warning(`${target.name}: ${first?.message ?? t('common.fail')}`);
        } catch (error) {
          MessagePlugin.error(`${target.name}: ${(error as Error).message}`);
        } finally {
          target.check = false;
        }
      }
      await fetchList();
      return;
    }
    if (type === 'enable' || type === 'disable') {
      for (const id of ids) {
        await putMusicSource(id, { isActive: type === 'enable' });
      }
      MessagePlugin.success(t('common.success'));
      await fetchList();
      return;
    }
    if (type === 'delete') {
      for (const id of ids) {
        await deleteMusicSource(id);
      }
      MessagePlugin.success(t('common.success'));
      await fetchList();
    }
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

const handleSave = async (): Promise<void> => {
  if (!form.name.trim() || !form.api.trim()) {
    MessagePlugin.warning(t('common.requiredHint') || '请输入完整信息');
    return;
  }
  saving.value = true;
  try {
    if (editingId.value) {
      await putMusicSource(editingId.value, { name: form.name.trim(), type: form.type, api: form.api.trim() });
    } else {
      await addMusicSource({ name: form.name.trim(), type: form.type, api: form.api.trim(), isActive: true });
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
.setting-music {
  padding: 0 0 var(--td-comp-paddingTB-s) 0;
  overflow-y: auto;
}
</style>
