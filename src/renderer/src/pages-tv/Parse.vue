<template>
  <div class="tv-parse">
    <h1 class="tv-title">{{ t('nav.parse') }}</h1>
    <div class="tv-parse__form">
      <div
        v-focusable="{ id: 'input-url' }"
        class="tv-card tv-card--input"
        contenteditable
        @input="onUrlInput"
        @keydown="onInputKey"
      >
        <span v-if="!url" class="tv-card__placeholder">{{ t('pages.parse.input.placeholder') }}</span>
        {{ url }}
      </div>
      <div v-focusable="{ id: 'btn-parse' }" class="tv-card tv-card--action" @click="parse">
        <t-icon name="link" class="tv-card__icon" />
        <span class="tv-card__label">{{ t('common.confirm') }}</span>
      </div>
    </div>

    <div v-if="result" class="tv-parse__result">
      <h2 class="tv-subtitle">{{ t('pages.parse.result') }}</h2>
      <div class="tv-grid">
        <div
          v-for="(item, idx) in resultLines"
          :key="idx"
          v-focusable="{ id: `res-${idx}` }"
          class="tv-card tv-card--result"
          @click="play(item)"
        >
          <span class="tv-card__label">{{ item.label }}</span>
        </div>
      </div>
    </div>
    <p v-if="!result && !loading" class="tv-empty">{{ t('pages.parse.input.placeholder') }}</p>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchAnalyzeActive, fetchParse } from '@/api/parse';
import { focusTo } from '@/tv/keymap';

const router = useRouter();
const { t } = useI18n();

const url = ref('');
const loading = ref(true);
const result = ref<any>(null);
const resultLines = ref<Array<{ label: string; url: string }>>([]);

const onUrlInput = (event: Event): void => {
  url.value = (event.target as HTMLElement).textContent || '';
};

const onInputKey = (event: KeyboardEvent): void => {
  // 输入框内只放行 Enter（确认）和 Escape（返回），方向键交给全局 keymap 处理
  if (!['Enter', 'Escape'].includes(event.key)) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    focusTo('btn-parse');
  }
};

const parse = async (): Promise<void> => {
  if (!url.value) return;
  try {
    // 取默认解析线路
    const activeResp = await fetchAnalyzeActive();
    const defaultLine = activeResp?.default ?? {};
    const id = defaultLine.id ?? '';

    const resp = await fetchParse({ id, url: url.value });
    const data = resp?.data ?? resp;
    result.value = data;
    const directUrl = data?.url ?? '';
    if (directUrl) {
      resultLines.value = [{ label: t('pages.parse.playDirect'), url: directUrl }];
    } else {
      resultLines.value = [];
    }
    requestAnimationFrame(() => {
      focusTo('res-0');
    });
  } catch {
    result.value = null;
    resultLines.value = [];
  }
};

const play = (item: { label: string; url: string }): void => {
  router.push(`/tv/player?url=${encodeURIComponent(item.url)}&type=parse`);
};

onMounted(() => {
  loading.value = false;
  requestAnimationFrame(() => {
    focusTo('input-url');
  });
});
</script>
<style lang="less" scoped>
.tv-parse {
  padding: var(--tv-spacing-xl);
}

.tv-title {
  margin-bottom: var(--tv-spacing-lg);
  color: var(--tv-text-primary);
  font-size: var(--tv-font-title);
}

.tv-parse__form {
  display: flex;
  gap: var(--tv-spacing-md);
  margin-bottom: var(--tv-spacing-lg);
}

.tv-card--input {
  flex: 1;
  min-height: 80px;
  align-items: flex-start;
  text-align: left;
  font-size: var(--tv-font-body);
  color: var(--tv-text-primary);
}

.tv-card--input .tv-card__placeholder {
  color: var(--tv-text-secondary);
  opacity: 0.5;
}

.tv-parse__result {
  margin-top: var(--tv-spacing-lg);
}

.tv-empty {
  margin-top: var(--tv-spacing-lg);
  color: var(--tv-text-secondary);
  font-size: var(--tv-font-body);
  text-align: center;
}
</style>
