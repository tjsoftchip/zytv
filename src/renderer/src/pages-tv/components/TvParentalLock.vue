<template>
  <!-- 儿童模式超时锁屏：全屏遮罩，PIN 解锁（复用软键盘 number 模式） -->
  <div v-if="locked" class="tv-overlay tv-parental-lock">
    <div class="tv-parental-lock__panel">
      <t-icon name="shield" class="tv-parental-lock__icon" />
      <div class="tv-subtitle">{{ t('pages.setting.tv.parental.lockedTitle') }}</div>
      <div class="tv-parental-lock__desc">{{ t('pages.setting.tv.parental.lockedDesc') }}</div>
      <div v-focusable="{ id: 'btn-lock-unlock' }" class="tv-chip" @click="showKeyboard = true">
        <t-icon name="lock-open" />
        <span>{{ t('pages.setting.tv.parental.unlock') }}</span>
      </div>
    </div>

    <tv-soft-keyboard
      v-model:visible="showKeyboard"
      mode="number"
      :initial="pin"
      :suggest="false"
      @input="pin = $event"
      @confirm="onConfirm"
    />
  </div>
</template>
<script setup lang="ts">
import { MessagePlugin } from 'tdesign-vue-next';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { fetchParentalStatus, verifyParentalPin } from '@/api/moment';
import { focusTo } from '@/tv/keymap';

import TvSoftKeyboard from './TvSoftKeyboard.vue';

/**
 * 儿童模式锁屏遮罩：TvLayout 层挂载。
 * 定时轮询 parental/status：enabled 且 remainingMinutes == 0（每日上限用尽）时
 * 全屏锁定；PIN 校验成功解锁 10 分钟（宽限窗口，避免立即再锁）。
 */
const { t } = useI18n();

const locked = ref(false);
const showKeyboard = ref(false);
const pin = ref('');

let pollTimer: number | undefined;
/** 解锁宽限期截止时间（本地内存态：期间不再锁屏） */
let unlockUntil = 0;

const check = async (): Promise<void> => {
  try {
    const resp = await fetchParentalStatus();
    const data = resp?.data;
    const overLimit = !!data?.enabled && data.dailyLimitMinutes > 0 && data.remainingMinutes === 0;
    locked.value = overLimit && Date.now() > unlockUntil;
    if (locked.value) requestAnimationFrame(() => focusTo('btn-lock-unlock'));
  } catch {
    // 状态获取失败不锁屏（服务未起/网络抖动）
  }
};

const onConfirm = async (value: string): Promise<void> => {
  const input = String(value).trim();
  if (!/^\d{4,8}$/.test(input)) return;
  try {
    const resp = await verifyParentalPin(input);
    if (resp?.success) {
      showKeyboard.value = false;
      pin.value = '';
      locked.value = false;
      // 宽限 10 分钟后重新评估
      unlockUntil = Date.now() + 10 * 60 * 1000;
      MessagePlugin.success(t('common.success'));
    } else {
      MessagePlugin.warning(t('pages.setting.tv.parental.pinWrong'));
    }
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

onMounted(async () => {
  await check();
  // 60s 轮询：上限用尽/跨天后及时锁屏
  pollTimer = window.setInterval(() => void check(), 60_000);
});

onBeforeUnmount(() => {
  if (pollTimer !== undefined) window.clearInterval(pollTimer);
});
</script>
