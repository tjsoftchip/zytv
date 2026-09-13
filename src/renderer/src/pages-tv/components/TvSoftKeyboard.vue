<template>
  <teleport to="body">
    <div v-if="visible" class="tv-overlay">
      <div class="tv-keyboard">
        <div class="tv-keyboard__preview">
          <!-- 只读展示区：物理键盘输入由 onPhysicalKey 全局监听捕获，焦点始终在虚拟键盘上导航 -->
          <input v-model="model" class="tv-keyboard__input" type="text" readonly />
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

        <!-- 键盘模式切换栏：拼音/英文 | 数字 | 符号 -->
        <div class="tv-keyboard__modebar">
          <div
            v-for="(m, mIdx) in modeItems"
            :key="m.value"
            v-focusable="{ id: `kb-mode-${mIdx}` }"
            class="tv-key"
            :class="[{ 'is-active': m.value === keyboardMode }]"
            :data-kb-mode="m.value"
            @click="switchKeyboardMode(m.value)"
          >
            {{ m.label }}
          </div>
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
import { computed, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { moveFocus } from '@/tv/focus';
import type { TvKeyEvent } from '@/tv/keymap';
import { defaultTvKeyHandler, focusTo, setTvKeyHandler } from '@/tv/keymap';
import { mergeCandidates, searchCandidates } from '@/tv/pinyin';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    mode?: 'text' | 'number';
    initial?: string;
    /** 是否启用拼音候选联想（搜索框用 true，解析 URL 输入用 false） */
    suggest?: boolean;
    /**
     * 平台动态搜索推荐：输入首字母/关键词时回调，返回匹配片名列表。
     * 提供后候选栏优先展示平台实时搜索结果（TVBox 同款），否则回退本地拼音词表。
     */
    suggestApi?: (q: string) => Promise<string[]>;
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

interface KbKey {
  type: 'char' | 'action';
  value?: string;
  label?: string;
  action?: 'backspace' | 'clear' | 'space' | 'confirm';
}

const toChar = (value: string): KbKey => ({ type: 'char', value, label: value });

/** 键盘模式：字母（拼音/英文）/ 数字 / 符号 */
type KeyboardMode = 'abc' | 'num' | 'sym';

const keyboardMode = ref<KeyboardMode>('abc');

const modeItems = computed(() => [
  { value: 'abc' as KeyboardMode, label: 'ABC' },
  { value: 'num' as KeyboardMode, label: '123' },
  { value: 'sym' as KeyboardMode, label: '#+=' },
]);

/** 符号键（中文输入场景常用标点与英文符号） */
const SYMBOL_KEYS = [
  '.',
  ',',
  ':',
  ';',
  '?',
  '!',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '<',
  '>',
  '&',
  '=',
  '@',
  '#',
  '$',
  '%',
  '^',
  '*',
  '-',
  '_',
  '+',
  '/',
  '\\',
  '|',
  '~',
  '`',
  '"',
  "'",
];

const rows = computed<KbKey[][]>(() => {
  if (keyboardMode.value === 'num') {
    return [
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map(toChar),
      [
        { type: 'action', label: t('common.clear'), action: 'clear' },
        { type: 'action', label: t('common.backspace'), action: 'backspace' },
        { type: 'action', label: t('common.space'), action: 'space' },
        { type: 'action', label: t('common.confirm'), action: 'confirm' },
      ],
    ];
  }
  if (keyboardMode.value === 'sym') {
    return [
      SYMBOL_KEYS.slice(0, 12).map(toChar),
      SYMBOL_KEYS.slice(12, 24).map(toChar),
      SYMBOL_KEYS.slice(24).map(toChar),
      [
        { type: 'action', label: t('common.clear'), action: 'clear' },
        { type: 'action', label: t('common.backspace'), action: 'backspace' },
        { type: 'action', label: t('common.space'), action: 'space' },
        { type: 'action', label: t('common.confirm'), action: 'confirm' },
      ],
    ];
  }
  // 字母键盘：拼音/英文（含数字行，便于 URL 输入）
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

/** 平台动态推荐结果（suggestApi 提供时优先展示，否则回退本地拼音词表） */
const dynamicCandidates = ref<string[]>([]);
let suggestTimer: number | undefined;

watch(
  () => pending.value,
  (q) => {
    if (suggestTimer !== undefined) {
      window.clearTimeout(suggestTimer);
      suggestTimer = undefined;
    }
    if (!q || !props.suggestApi) {
      dynamicCandidates.value = [];
      return;
    }
    // 防抖 250ms 后请求平台搜索推荐，避免每个字符都发请求
    suggestTimer = window.setTimeout(async () => {
      try {
        const list = await props.suggestApi!(q);
        dynamicCandidates.value = Array.isArray(list) ? list.slice(0, 12) : [];
      } catch {
        dynamicCandidates.value = [];
      }
    }, 250);
  },
);

const candidates = computed(() => {
  if (!showCandidates.value) return [];
  // 平台实时搜索结果优先：直连源站搜索接口（源站数据库自带拼音索引，TVBox 同款），
  // 覆盖本地词表外的热播新片（如 frxxz → 凡人修仙传）；本地拼音候选即时兜底补齐。
  const local = searchCandidates(pending.value, 12);
  const site = props.suggestApi ? dynamicCandidates.value : [];
  return mergeCandidates(site, local, 12);
});

const replacePending = (text: string): void => {
  model.value = model.value.slice(0, Math.max(0, model.value.length - pending.value.length)) + text;
  emit('input', model.value);
};

const pickCandidate = (cand: string): void => {
  replacePending(cand);
  requestAnimationFrame(() => focusTo('kb-0-0'));
};

/**
 * 物理键盘输入：焦点始终在虚拟键盘上（避免被输入框束缚），
 * 这里通过全局 keydown 捕获可打印字符与 Backspace 输入到 model。
 * 方向键/Enter/Escape 等语义键仍由 keymap 的 activeHandler 处理。
 */
const onPhysicalKey = (event: KeyboardEvent): void => {
  // 语义键已由先注册的 keymap 监听处理并 preventDefault，这里只补录可打印字符，
  // 否则同一 Backspace 会被两处各删一次字符
  if (event.defaultPrevented) return;
  const { key } = event;
  // 只处理可打印字符与退格，其他交给语义键处理（方向/Enter/Escape/menu）
  if (key === 'Backspace') {
    if (model.value.length) {
      model.value = model.value.slice(0, -1);
      emit('input', model.value);
    }
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (key.length !== 1) return;
  // 语义键由 keymap 拦截（Enter/Space/Escape/方向键/menu 等），这里跳过
  if (
    ['Enter', ' ', 'Escape', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'm', 'M'].includes(key)
  ) {
    return;
  }
  model.value += key;
  emit('input', model.value);
  event.preventDefault();
  event.stopPropagation();
};

const onKey = (key: KbKey): void => {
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
        focusTo(props.suggest && showCandidates.value ? 'cand-0' : 'kb-mode-0');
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
      // 键盘模式切换栏内确认 → 切换模式
      const mode = target?.dataset.kbMode;
      if (mode === 'abc' || mode === 'num' || mode === 'sym') {
        switchKeyboardMode(mode);
        raw.preventDefault();
        return;
      }
      const id = (target?.dataset.focusId ?? '') as string;
      const key = keysById.get(id);
      if (key) onKey(key);
      raw.preventDefault();
      break;
    }
    case 'back':
      // 返回/Esc/遥控返回 统一关闭键盘：
      // 遥控返回键在 DOM 层即 Backspace（Linux KEY_BACKSPACE=14 → key='Backspace'），
      // 与物理退格无法区分——若在此删字符会导致"按返回无法关闭键盘"（实测问题）。
      // 删字符统一走虚拟键盘退格键（kb 行内 backspace action）。
      close();
      raw.preventDefault();
      break;
    case 'volume-up':
    case 'volume-down':
      // 音量键与输入无关：交回默认处理器调节全局音量并弹 OSD
      defaultTvKeyHandler(event, raw);
      break;
    case 'menu':
      // 物理键盘 M 键（KeyM）应输入字母 m/M，而不是触发菜单激活
      if (raw.code === 'KeyM') {
        model.value += raw.key;
        emit('input', model.value);
        raw.preventDefault();
        return;
      }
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

// 候选栏变化时重建按键索引（候选键在 handleTvKey 里走 data-cand 分支直接选中，
// 无需登记进 keysById，避免与普通字符键混淆）
const keysById = new Map<string, KbKey>();
const rebuildIndex = (): void => {
  keysById.clear();
  rows.value.forEach((row, rIdx) => {
    row.forEach((key, kIdx) => {
      keysById.set(`kb-${rIdx}-${kIdx}`, key);
    });
  });
};

/** 键盘模式切换：切到对应模式并重建按键索引，焦点回到该模式首个键 */
const switchKeyboardMode = (mode: KeyboardMode): void => {
  keyboardMode.value = mode;
  rebuildIndex();
  requestAnimationFrame(() => focusTo('kb-mode-0'));
};

const close = (): void => {
  emit('update:visible', false);
};

let restoreHandler: (() => void) | null = null;

/** 聚焦定时器：键盘 DOM 可能延迟挂载，重试直到 kb-0-0 注册成功 */
let focusTimer: number | undefined;
const FOCUS_RETRY_COUNT = 10;
const FOCUS_RETRY_INTERVAL = 50;

const focusKeyboard = (): void => {
  if (focusTimer !== undefined) {
    window.clearTimeout(focusTimer);
    focusTimer = undefined;
  }
  let retry = 0;
  const attempt = (): void => {
    // focusTo 对未注册 id 静默失败，这里先确认注册成功再聚焦
    if (document.querySelector('[data-focus-id="kb-0-0"]')) {
      focusTo('kb-0-0');
      return;
    }
    retry += 1;
    if (retry < FOCUS_RETRY_COUNT) {
      focusTimer = window.setTimeout(attempt, FOCUS_RETRY_INTERVAL);
    } else {
      focusTimer = undefined;
    }
  };
  attempt();
};

/** 还原全局按键处理器与物理键盘监听，清掉挂起的定时器 */
const teardown = (): void => {
  restoreHandler?.();
  restoreHandler = null;
  window.removeEventListener('keydown', onPhysicalKey, true);
  if (focusTimer !== undefined) {
    window.clearTimeout(focusTimer);
    focusTimer = undefined;
  }
  if (suggestTimer !== undefined) {
    window.clearTimeout(suggestTimer);
    suggestTimer = undefined;
  }
};

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      model.value = props.initial;
      rebuildIndex();
      restoreHandler = setTvKeyHandler(handleTvKey);
      // 物理键盘输入监听：捕获可打印字符（方向/Enter/Escape 等语义键由 keymap 拦截）
      window.addEventListener('keydown', onPhysicalKey, true);
      requestAnimationFrame(() => {
        // 焦点落在虚拟键盘首个按键上（带重试，避免 DOM 未就绪时聚焦失败）
        focusKeyboard();
      });
    } else {
      teardown();
    }
  },
  { immediate: true },
);

// 键盘输入过程中同步重建候选键索引
watch(candidates, () => {
  if (props.visible) rebuildIndex();
});

// 组件卸载兜底：键盘可见状态下路由切换时，visible watcher 不会触发 false 分支，
// 不清理会永久劫持 TV 按键映射并泄漏全局监听
onUnmounted(teardown);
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

/* 键盘模式切换栏 */
.tv-keyboard__modebar {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: var(--tv-spacing-xs);
}

.tv-keyboard__modebar .tv-key.is-active {
  background: var(--td-brand-color, #0052d9);
  color: #fff;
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

/* 低分辨率（720p 等 ≤800px 高）紧凑适配：缩小候选栏/模式栏/预览区，与主题媒体查询一致 */
@media (height <= 800px) {
  .tv-keyboard__input {
    font-size: 20px;
  }

  .tv-keyboard__modebar {
    gap: 6px;
  }

  .tv-keyboard__candbar {
    gap: 6px;
    min-height: 36px;
  }

  .tv-cand {
    min-width: 72px;
    padding: 4px 10px;
    font-size: 19px;
  }
}
</style>
