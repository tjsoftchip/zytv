<template>
  <div class="setting-ktv view-component-container">
    <div class="ktv-dir-card">
      <div class="ktv-dir-card__title">{{ $t('pages.setting.ktv.dir.title') }}</div>
      <div class="ktv-dir-card__body">
        <div class="dir-row">
          <span class="dir-row__label">{{ $t('pages.setting.ktv.dir.current') }}</span>
          <t-input :model-value="state.dir" readonly class="dir-row__value" />
        </div>
        <div class="dir-row">
          <span class="dir-row__label">{{ $t('pages.setting.ktv.dir.defaultTip') }}</span>
          <span class="dir-row__default">{{ state.defaultDir }}</span>
        </div>
        <div class="dir-row">
          <span class="dir-row__label">{{ $t('common.custom') }}</span>
          <t-input v-model="state.customDir" class="dir-row__value" :placeholder="state.defaultDir" />
        </div>
        <div class="dir-actions">
          <t-button size="small" variant="outline" @click="handleChoose">
            {{ $t('pages.setting.ktv.dir.choose') }}
          </t-button>
          <t-button size="small" variant="outline" @click="handleOpen">
            {{ $t('pages.setting.ktv.dir.open') }}
          </t-button>
          <t-button size="small" variant="outline" @click="handleRestore">
            {{ $t('pages.setting.ktv.dir.restore') }}
          </t-button>
          <t-button size="small" theme="primary" :loading="state.saving" @click="handleSave">
            {{ $t('common.save') }}
          </t-button>
        </div>
        <p class="ktv-dir-card__hint">{{ $t('pages.setting.ktv.dir.hint') }}</p>
      </div>
    </div>
    <div class="ktv-dir-card">
      <div class="ktv-dir-card__title">{{ $t('pages.setting.ktv.library.title') }}</div>
      <div class="ktv-dir-card__body">
        <div class="dir-row">
          <span class="dir-row__label">{{ $t('common.custom') }}</span>
          <t-input
            v-model="libraryPath"
            class="dir-row__value"
            :placeholder="$t('pages.setting.ktv.library.placeholder')"
            readonly
          />
        </div>
        <div class="dir-actions">
          <t-button size="small" variant="outline" @click="handleChooseLibrary">
            {{ $t('pages.setting.ktv.dir.choose') }}
          </t-button>
          <t-button size="small" variant="outline" @click="handleClearLibrary">
            {{ $t('common.clear') }}
          </t-button>
          <t-button size="small" theme="primary" :loading="savingLibrary" @click="handleSaveLibrary">
            {{ $t('common.save') }}
          </t-button>
        </div>
        <p class="ktv-dir-card__hint">{{ $t('pages.setting.ktv.library.hint') }}</p>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { MessagePlugin } from 'tdesign-vue-next';
import { onMounted, reactive, ref } from 'vue';

import { fetchKtvConfig, saveKtvConfig } from '@/api/ktv';
import { fetchSetup, putSetting } from '@/api/setting';
import { t } from '@/locales';
import { bridge } from '@/utils/bridge';

const state = reactive({
  dir: '',
  defaultDir: '',
  customDir: '',
  saving: false,
});

const libraryPath = ref('');
const savingLibrary = ref(false);

const refreshConfig = async (): Promise<void> => {
  try {
    const resp = await fetchKtvConfig();
    state.dir = resp?.dir ?? '';
    state.defaultDir = resp?.defaultDir ?? '';
    state.customDir = resp?.customDir ?? '';
  } catch {
    /* 服务未就绪时静默，用户可点保存重试 */
  }
  try {
    const setup = await fetchSetup();
    libraryPath.value = ((setup as Record<string, unknown>)?.ktvLibraryPath as string) ?? '';
  } catch {
    /* 静默 */
  }
};

const handleChoose = async (): Promise<void> => {
  const dir = await bridge.selectFolderDialog({ title: t('pages.setting.ktv.dir.choose') });
  if (dir) state.customDir = dir;
};

const handleOpen = async (): Promise<void> => {
  const target = state.dir || state.defaultDir;
  if (target) await bridge.openPath(target);
};

const handleRestore = async (): Promise<void> => {
  state.customDir = '';
  await handleSave();
};

const handleSave = async (): Promise<void> => {
  state.saving = true;
  try {
    const resp = await saveKtvConfig({ dir: state.customDir ?? '' });
    state.dir = resp?.dir ?? '';
    state.defaultDir = resp?.defaultDir ?? '';
    MessagePlugin.success(t('common.saveSuccess'));
  } catch (error) {
    console.error('Failed to save KTV directory:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    state.saving = false;
  }
};

const handleChooseLibrary = async (): Promise<void> => {
  const dir = await bridge.selectFolderDialog({ title: t('pages.setting.ktv.library.title') });
  if (dir) libraryPath.value = dir;
};

const handleClearLibrary = (): void => {
  libraryPath.value = '';
};

const handleSaveLibrary = async (): Promise<void> => {
  savingLibrary.value = true;
  try {
    await putSetting({ key: 'ktvLibraryPath', value: libraryPath.value });
    MessagePlugin.success(t('common.saveSuccess'));
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    savingLibrary.value = false;
  }
};

onMounted(refreshConfig);
</script>
<style lang="less" scoped>
.ktv-dir-card {
  padding: 16px;
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-medium);

  &__title {
    font-size: 15px;
    font-weight: 600;
    margin-bottom: 14px;
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  &__hint {
    margin-top: 4px;
    font-size: 12px;
    color: var(--td-text-color-secondary);
    line-height: 1.6;
  }
}

.dir-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;

  &__label {
    flex: 0 0 130px;
    color: var(--td-text-color-primary);
  }

  &__value {
    flex: 1;
    min-width: 0;
  }

  &__default {
    flex: 1;
    min-width: 0;
    color: var(--td-text-color-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.dir-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}
</style>
