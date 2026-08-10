<template>
  <div class="tv-setting">
    <h1 class="tv-title">{{ t('nav.setting') }}</h1>
    <div class="tv-grid">
      <div
        v-for="(group, gIdx) in groups"
        :key="group.id"
        v-focusable="{ id: `grp-${gIdx}` }"
        class="tv-card tv-card--group"
        @click="toggleGroup(group)"
      >
        <t-icon :name="group.icon" class="tv-card__icon" />
        <span class="tv-card__label">{{ t(group.label) }}</span>
        <t-icon :name="group.expanded ? 'chevron-down' : 'chevron-right'" class="tv-card__expand" />
      </div>

      <template v-for="(group, gIdx) in groups" :key="`items-${group.id}`">
        <div
          v-for="(item, iIdx) in group.expanded ? group.items : []"
          :key="`${group.id}-${item.key}`"
          v-focusable="{ id: `grp-${gIdx}-item-${iIdx}` }"
          class="tv-card tv-card--item"
          @click="onItem(group, item)"
        >
          <span class="tv-card__label">{{ t(item.label) }}</span>
          <span class="tv-card__value">{{ formatValue(item) }}</span>
        </div>
      </template>
    </div>
  </div>
</template>
<script setup lang="ts">
import { onMounted, reactive } from 'vue';
import { useI18n } from 'vue-i18n';

import { getSettingDetail, putSetting } from '@/api/setting';
import { focusTo } from '@/tv/keymap';

const { t } = useI18n();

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
    items: [
      { key: 'player', label: 'pages.setting.tv.play.player' },
      { key: 'autoNext', label: 'pages.setting.tv.play.autoNext' },
    ],
  },
  {
    id: 'grp-live',
    label: 'pages.setting.tv.group.live',
    icon: 'radio-wave',
    expanded: false,
    items: [{ key: 'iptv', label: 'pages.setting.tv.live.iptv' }],
  },
]);

const toggleGroup = (group: SettingGroup): void => {
  group.expanded = !group.expanded;
};

const formatValue = (item: SettingItem): string => {
  const v = item.value;
  if (typeof v === 'boolean') return v ? t('common.on') : t('common.off');
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v || '-';
  if (Array.isArray(v)) return String(v.length);
  return '-';
};

const onItem = async (_group: SettingGroup, item: SettingItem): Promise<void> => {
  // 布尔值切变，其他类型在 TV 模式下暂用占位（后续可弹虚拟键盘）
  if (typeof item.value !== 'boolean') return;
  try {
    const newValue = !item.value;
    await putSetting({ key: item.key, value: newValue });
    item.value = newValue;
  } catch {
    // 设置失败静默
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
  padding: var(--tv-spacing-xl);
}

.tv-title {
  margin-bottom: var(--tv-spacing-lg);
  color: var(--tv-text-primary);
  font-size: var(--tv-font-title);
}

.tv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(400px, 1fr));
  gap: var(--tv-spacing-md);
}

.tv-card--group {
  flex-direction: row;
  justify-content: space-between;
  min-height: 96px;
}

.tv-card--group .tv-card__label {
  flex: 1;
  text-align: left;
}

.tv-card--group .tv-card__expand {
  font-size: 32px;
  color: var(--tv-text-secondary);
}

.tv-card--item {
  flex-direction: row;
  justify-content: space-between;
  min-height: 72px;
  padding: var(--tv-spacing-sm) var(--tv-spacing-md);
}

.tv-card--item .tv-card__label {
  flex: 1;
  text-align: left;
}

.tv-card--item .tv-card__value {
  color: var(--tv-text-secondary);
  font-size: var(--tv-font-body);
}
</style>
