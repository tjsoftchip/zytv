<template>
  <teleport to="body">
    <div v-if="visible" class="tv-overlay">
      <div class="tv-keyboard">
        <div class="tv-keyboard__preview">
          <input
            ref="inputRef"
            v-model="model"
            class="tv-keyboard__input"
            type="text"
            :readonly="!physicalInput"
            @input="onInput"
            @keydown.enter="onEnter"
            @focus="physicalInput = true"
          />
        </div>

        <div v-if="showCandidates" class="tv-keyboard__candbar">
          <div
            v-for="(cand, cIdx) in candidates"
            :key="cand"
            v-focusable="{ id: `cand-${cIdx}` }"
            class="tv-cand"
            :data-cand="cand"
            @click="pickCandidate(cand)"
          >
            {{ cand }}
          </div>
          <div v-if="!candidates.length" class="tv-cand tv-cand--empty">{{ t('common.noCandidates') }}</div>
        </div>

        <div class="tv-keyboard__rows">
          <div v-for="(row, rIdx) in rows" :key="rIdx" class="tv-keyboard__row">
            <div
              v-for="(key, kIdx) in row"
              :key="`${rIdx}-${kIdx}`"
              v-focusable="{ id: `kb-${rIdx}-${kIdx}` }"
              class="tv-key"
              :class="[{ 'is-action': key.type === 'action' }]"
              :data-kb="key.type === 'char' ? key.value : ''"
              @click="onKey(key)"
            >
              {{ key.label || key.value }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </teleport>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { moveFocus } from '@/tv/focus';
import type { TvKeyEvent } from '@/tv/keymap';
import { focusTo, setTvKeyHandler } from '@/tv/keymap';
import { searchCandidates } from '@/tv/pinyin';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    mode?: 'text' | 'number';
    initial?: string;
    /** 是否启用拼音候选联想（搜索框用 true，解析 URL 输入用 false） */
    suggest?: boolean;
  }>(),
  { mode: 'text', initial: '', suggest: true },
);

const emit = defineEmits<{
  (e: 'update:visible', v: boolean): void;
  (e: 'input', v: string): void;
  (e: 'confirm', v: string): void;
}>();

const { t } = useI18n();

const model = ref(props.initial);
/** 是否正在用物理键盘输入（input 获得焦点时置 true，虚拟键盘按键后回 false） */
const physicalInput = ref(false);
const inputRef = ref<HTMLInputElement | null>(null);

interface KbKey {
  type: 'char' | 'action';
  value?: string;
  label?: string;
  action?: 'backspace' | 'clear' | 'space' | 'confirm';
}

const toChar = (value: string): KbKey => ({ type: 'char', value, label: value });

const rows = computed<KbKey[][]>(() => {
  if (props.mode === 'number') {
    return [
      ['1', '2', '3', '4', '5'].map(toChar),
      ['6', '7', '8', '9', '0'].map(toChar),
      [
        { type: 'action', label: t('common.clear'), action: 'clear' },
        { type: 'action', label: t('common.confirm'), action: 'confirm' },
      ],
    ];
  }
  return [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'].map(toChar),
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'].map(toChar),
    [
      ...['z', 'x', 'c', 'v', 'b', 'n', 'm'].map(toChar),
      { type: 'action', label: t('common.backspace'), action: 'backspace' },
    ],
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map(toChar),
    ['.', ',', ':', '/', '-', '_', '?', '&', '=', '@'].map(toChar),
    [
      { type: 'action', label: t('common.clear'), action: 'clear' },
      { type: 'action', label: t('common.space'), action: 'space' },
      { type: 'action', label: t('common.confirm'), action: 'confirm' },
    ],
  ];
});

/** 末尾未转换的拼音片段（用于候选联想） */
const pending = computed(() => {
  const m = model.value.match(/[a-z0-9]+$/i);
  return m ? m[0] : '';
});

const showCandidates = computed(() => props.suggest && props.mode === 'text' && pending.value.length >= 1);

const candidates = computed(() => {
  if (!showCandidates.value) return [];
  return searchCandidates(pending.value, 12);
});

const replacePending = (text: string): void => {
  model.value = model.value.slice(0, Math.max(0, model.value.length - pending.value.length)) + text;
  emit('input', model.value);
};

const pickCandidate = (cand: string): void => {
  replacePending(cand);
  requestAnimationFrame(() => focusTo('kb-0-0'));
};

/** 物理键盘 input 输入时同步 model 与父组件 */
const onInput = (): void => {
  emit('input', model.value);
};

/** 物理键盘 Enter：补全未完成拼音候选后确认 */
const onEnter = (): void => {
  if (candidates.value.length) replacePending(candidates.value[0]);
  emit('confirm', model.value);
};

const onKey = (key: KbKey): void => {
  // 点击虚拟键盘按键时退出物理输入模式（焦点回到虚拟键盘导航）
  physicalInput.value = false;
  if (key.type === 'char') {
    model.value += key.value ?? '';
    emit('input', model.value);
    return;
  }
  switch (key.action) {
    case 'backspace':
      model.value = model.value.slice(0, -1);
      emit('input', model.value);
      break;
    case 'clear':
      model.value = '';
      emit('input', model.value);
      break;
    case 'space':
      if (candidates.value.length) {
        pickCandidate(candidates.value[0]);
      } else {
        model.value += ' ';
        emit('input', model.value);
      }
      break;
    case 'confirm':
      // 还有未完成的拼音时先补上首个候选，再完成输入
      if (candidates.value.length) replacePending(candidates.value[0]);
      emit('confirm', model.value);
      break;
  }
};

const handleTvKey = (event: TvKeyEvent, raw: KeyboardEvent): void => {
  const target = document.activeElement as HTMLElement | null;
  const isKbKey = !!target?.closest('.tv-keyboard');
  switch (event) {
    case 'move-up':
    case 'move-down':
    case 'move-left':
    case 'move-right': {
      moveFocus(event.replace('move-', '') as 'up' | 'down' | 'left' | 'right');
      raw.preventDefault();
      break;
    }
    case 'confirm': {
      if (!isKbKey) {
        focusTo(props.suggest && showCandidates.value ? 'cand-0' : 'kb-0-0');
        raw.preventDefault();
        return;
      }
      // 候选栏内确认 → 选中该候选
      if (target?.closest('.tv-keyboard__candbar')) {
        const cand = target.dataset.cand ?? '';
        if (cand) {
          pickCandidate(cand);
          raw.preventDefault();
          return;
        }
      }
      const id = (target?.dataset.focusId ?? '') as string;
      const key = keysById.get(id);
      if (key) onKey(key);
      raw.preventDefault();
      break;
    }
    case 'back':
      close();
      raw.preventDefault();
      break;
    case 'menu':
      if (isKbKey) {
        if (target?.closest('.tv-keyboard__candbar')) {
          const cand = target.dataset.cand ?? '';
          if (cand) pickCandidate(cand);
        } else {
          const id = (target?.dataset.focusId ?? '') as string;
          const key = keysById.get(id);
          if (key) onKey(key);
        }
      }
      raw.preventDefault();
      break;
  }
};

// 候选栏变化时重新合并 rows + candidates 索引
const keysById = new Map<string, KbKey>();
const rebuildIndex = (): void => {
  keysById.clear();
  rows.value.forEach((row, rIdx) => {
    row.forEach((key, kIdx) => {
      keysById.set(`kb-${rIdx}-${kIdx}`, key);
    });
  });
  candidates.value.forEach((_, cIdx) => {
    keysById.set(`cand-${cIdx}`, { type: 'char', value: '', label: candidates.value[cIdx] });
  });
};

const close = (): void => {
  emit('update:visible', false);
};

let restoreHandler: (() => void) | null = null;

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      model.value = props.initial;
      rebuildIndex();
      restoreHandler = setTvKeyHandler(handleTvKey);
      requestAnimationFrame(() => {
        // 优先聚焦物理输入框（支持键盘直接打字），方向键会通过焦点导航自然移入虚拟键盘
        inputRef.value?.focus();
      });
    } else {
      restoreHandler?.();
      restoreHandler = null;
    }
  },
  { immediate: true },
);

// 键盘输入过程中同步重建候选键索引
watch(candidates, () => {
  if (props.visible) rebuildIndex();
});
</script>
<style lang="less" scoped>
/* 物理键盘输入框（预览区） */
.tv-keyboard__input {
  flex: 1;
  width: 100%;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--tv-text-primary);
  font-size: var(--tv-font-body);
  caret-color: var(--td-brand-color, #0052d9);
}

/* 键盘候选栏 */
.tv-keyboard__candbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--tv-spacing-xs);
  min-height: 52px;
}
.tv-cand {
  min-width: 96px;
  padding: var(--tv-spacing-sm) var(--tv-spacing-md);
  border-radius: var(--tv-radius-sm);
  background: var(--td-bg-color-secondarycontainer, #2a2a2a);
  color: var(--tv-text-primary);
  font-size: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  user-select: none;
}
.tv-cand--empty {
  width: 100%;
  color: var(--tv-text-secondary);
  background: transparent;
}
</style>
