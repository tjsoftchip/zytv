<template>
  <div class="tv-setting">
    <h1 class="tv-title">
      {{ t('nav.setting') }}
      <div v-focusable="{ id: 'btn-back' }" class="tv-chip" style="margin-left: var(--tv-spacing-lg)" @click="goBack">
        <t-icon name="chevron-left" />
        <span>{{ t('common.back') }}</span>
      </div>
    </h1>

    <div v-for="(group, gIdx) in groups" :key="group.id" class="tv-setting-block">
      <div v-focusable="{ id: `grp-${gIdx}` }" class="tv-setting-row" @click="toggleGroup(group)">
        <span class="tv-setting-row__label">
          <t-icon :name="group.icon" class="tv-setting-row__icon" />
          {{ t(group.label) }}
        </span>
        <span class="tv-setting-row__value">
          <t-icon :name="group.expanded ? 'chevron-down' : 'chevron-right'" />
        </span>
      </div>

      <template v-if="group.expanded">
        <div
          v-for="(item, iIdx) in group.items"
          :key="`${group.id}-${item.key}`"
          v-focusable="{ id: `item-${gIdx}-${iIdx}` }"
          class="tv-setting-row"
          @click="onItem(item)"
        >
          <span class="tv-setting-row__label">{{ t(item.label) }}</span>
          <span class="tv-setting-row__value">{{ formatValue(item) }}</span>
        </div>
      </template>
    </div>

    <!-- 播放源地址输入软键盘 -->
    <tv-soft-keyboard
      v-model:visible="showKeyboard"
      mode="text"
      :initial="sourceUrl"
      :suggest="false"
      @input="sourceUrl = $event"
      @confirm="onSourceConfirm"
    />
  </div>
</template>
<script setup lang="ts">
import { DATA_SIMPLE_TYPE } from '@shared/config/data';
import { PLAYER_TYPE } from '@shared/config/setting';
import { onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { dataDbSimpleImport } from '@/api/data';
import { getSettingDetail, putSetting } from '@/api/setting';
import { focusTo } from '@/tv/keymap';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

interface SettingItem {
  key: string;
  label: string;
  value?: any;
}

interface SettingGroup {
  id: string;
  label: string;
  icon: string;
  expanded: boolean;
  items: SettingItem[];
}

const { t } = useI18n();
const router = useRouter();

const groups = reactive<SettingGroup[]>([
  {
    id: 'grp-base',
    label: 'pages.setting.tv.group.base',
    icon: 'setting',
    expanded: false,
    items: [
      { key: 'zoom', label: 'pages.setting.tv.base.zoom' },
      { key: 'hardwareAcceleration', label: 'pages.setting.tv.base.hardwareAcceleration' },
    ],
  },
  {
    id: 'grp-play',
    label: 'pages.setting.tv.group.play',
    icon: 'play-circle',
    expanded: false,
    items: [{ key: 'player', label: 'pages.setting.tv.play.player' }],
  },
  {
    id: 'grp-live',
    label: 'pages.setting.tv.group.live',
    icon: 'radio-wave',
    expanded: false,
    items: [{ key: 'defaultIptv', label: 'pages.setting.tv.live.defaultIptv' }],
  },
  {
    id: 'grp-source',
    label: 'pages.setting.nav.dataManage',
    icon: 'download',
    expanded: false,
    items: [
      { key: 'importFilm', label: 'pages.setting.nav.filmSource' },
      { key: 'importLive', label: 'pages.setting.nav.liveSource' },
      { key: 'importParse', label: 'pages.setting.nav.parseSource' },
    ],
  },
]);

const goBack = (): void => {
  router.back();
};

const toggleGroup = (group: SettingGroup): void => {
  group.expanded = !group.expanded;
};

/** TV 模式可选播放器：西瓜(xgplayer) / 艺术(artplayer)，与普通模式一致 */
const PLAYER_TYPES = [PLAYER_TYPE.XGPLAYER, PLAYER_TYPE.ARTPLAYER] as const;

const playerLabel = (type: string): string => {
  const key = type === PLAYER_TYPE.XGPLAYER ? 'media.playerMap.xgplayer' : 'media.playerMap.artplayer';
  return t(key);
};

/** 播放源导入状态（成功/失败提示，展示在对应行右侧） */
const sourceMsg = ref('');
const showKeyboard = ref(false);
const sourceUrl = ref('');

const formatValue = (item: SettingItem): string => {
  const v = item.value;
  if (item.key === 'player') {
    const type = typeof v === 'object' && v ? v.type : v;
    return typeof type === 'string' ? playerLabel(type) : '-';
  }
  if (item.key.startsWith('import')) {
    return sourceMsg.value || t('common.import');
  }
  if (typeof v === 'boolean') return v ? t('common.on') : t('common.off');
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v || '-';
  if (Array.isArray(v)) return String(v.length);
  return '-';
};

const onItem = async (item: SettingItem): Promise<void> => {
  // 播放源导入：打开软键盘输入 tvbox 格式源地址
  if (item.key.startsWith('import')) {
    sourceMsg.value = '';
    sourceUrl.value = '';
    showKeyboard.value = true;
    return;
  }

  // 播放器类型：循环切换 xgplayer ↔ artplayer
  if (item.key === 'player') {
    const current = typeof item.value === 'object' && item.value ? item.value.type : item.value;
    const idx = PLAYER_TYPES.indexOf(current);
    const next = PLAYER_TYPES[(idx + 1) % PLAYER_TYPES.length] ?? PLAYER_TYPES[0];
    const value = {
      type: next,
      external: typeof item.value === 'object' && item.value ? (item.value.external ?? '') : '',
    };
    try {
      await putSetting({ key: 'player', value });
      item.value = value;
    } catch {
      // 设置失败静默
    }
    return;
  }

  if (typeof item.value !== 'boolean') return;
  try {
    const newValue = !item.value;
    await putSetting({ key: item.key, value: newValue });
    item.value = newValue;
  } catch {
    // 设置失败静默
  }
};

/** 播放源地址确认：走普通模式同款 tvbox 简捷导入，追加不清空原有数据 */
const onSourceConfirm = async (value: string): Promise<void> => {
  showKeyboard.value = false;
  const api = value.trim();
  if (!api) return;
  try {
    const resp = await dataDbSimpleImport({ putType: 'additional', api, remoteType: DATA_SIMPLE_TYPE.TVBOX });
    sourceMsg.value = resp?.success ? t('common.success') : `${t('common.fail')}: ${resp?.message || ''}`;
  } catch {
    sourceMsg.value = t('common.fail');
  }
};

const loadValues = async (): Promise<void> => {
  for (const group of groups) {
    for (const item of group.items) {
      try {
        const resp = await getSettingDetail(item.key);
        item.value = resp?.data ?? resp;
      } catch {
        // 取值失败留 undefined
      }
    }
  }
};

onMounted(async () => {
  await loadValues();
  requestAnimationFrame(() => {
    focusTo('grp-0');
  });
});
</script>
<style lang="less" scoped>
.tv-setting {
  padding: var(--tv-spacing-lg) 0;
}

.tv-title {
  display: flex;
  align-items: center;
  margin-bottom: var(--tv-spacing-lg);
  color: var(--tv-text-primary);
  font-size: var(--tv-font-title);
}

.tv-setting-block {
  margin-bottom: var(--tv-spacing-md);
}

.tv-setting-row__icon {
  margin-right: var(--tv-spacing-sm);
  vertical-align: -2px;
}
</style>
