<template>
  <div class="tv-shell">
    <aside class="tv-sidebar">
      <div class="tv-sidebar__logo">zytv</div>
      <div
        v-for="item in navItems"
        :key="item.id"
        v-focusable="{ id: item.id }"
        class="tv-nav-item"
        :class="[{ 'is-active': activeId === item.id }]"
        @click="go(item)"
      >
        <t-icon :name="item.icon" />
        <span>{{ t(item.label) }}</span>
      </div>
      <div class="tv-sidebar__foot"><t-icon name="control-platform" /> {{ t('common.tvRemoteHint') }}</div>
      <!-- 桌面模式切换：移除 ?mode=tv 整页刷新，router 按 isTvMode() 切回桌面路由表 -->
      <div v-focusable="{ id: 'nav-desktop' }" class="tv-nav-item" @click="goDesktop">
        <t-icon name="desktop" />
        <span>{{ t('nav.desktop') }}</span>
      </div>
      <!-- 儿童模式快捷开关：开启直达（家长先设好 PIN），退出需 PIN 校验 -->
      <div
        v-focusable="{ id: 'nav-kids' }"
        class="tv-nav-item"
        :class="[{ 'is-active': kidsMode }]"
        @click="toggleKidsMode"
      >
        <t-icon :name="kidsMode ? 'lock-on' : 'lock-off'" />
        <span>{{ t('pages.setting.tv.parental.enabled') }}</span>
      </div>
      <!-- 系统关机：两步确认防误触（与 History 清空一致的交互模式） -->
      <div
        v-focusable="{ id: 'nav-shutdown' }"
        class="tv-nav-item is-danger"
        :class="[{ 'is-confirming': shutdownConfirming }]"
        @click="onShutdownClick"
      >
        <t-icon name="poweroff" />
        <span>{{ shutdownConfirming ? t('common.confirm') : t('common.shutdown') }}</span>
      </div>
    </aside>

    <main class="tv-content">
      <router-view />
    </main>

    <!-- 小窗播放器：Player 页最小化的会话（播放页自身不显示） -->
    <tv-mini-player v-if="route.path !== '/tv/player'" />

    <!-- 语音遥控（全局）：麦克风按钮 + 意图执行（播放/暂停/音量/搜索/返回…） -->
    <tv-voice-control v-if="route.path !== '/tv/player'" />

    <!-- 儿童模式锁屏遮罩：每日观看上限用尽时全屏锁定（PIN 解锁） -->
    <tv-parental-lock />

    <!-- 儿童模式退出 PIN 软键盘 -->
    <tv-soft-keyboard
      v-model:visible="kidsPinVisible"
      mode="number"
      :initial="kidsPin"
      :suggest="false"
      @input="kidsPin = $event"
      @confirm="onKidsPinConfirm"
    />
  </div>
</template>
<script setup lang="ts">
import { MessagePlugin } from 'tdesign-vue-next';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { fetchParentalStatus, setParentalEnabled, verifyParentalPin } from '@/api/moment';
import { bridge } from '@/utils/bridge';

import TvMiniPlayer from './components/TvMiniPlayer.vue';
import TvParentalLock from './components/TvParentalLock.vue';
import TvSoftKeyboard from './components/TvSoftKeyboard.vue';
import TvVoiceControl from './components/TvVoiceControl.vue';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();

interface NavItem {
  id: string;
  icon: string;
  label: string;
  path: string;
}

const navItems: NavItem[] = [
  { id: 'nav-home', icon: 'home', label: 'nav.home', path: '/tv' },
  { id: 'nav-film', icon: 'film', label: 'nav.film', path: '/tv/film/list' },
  { id: 'nav-live', icon: 'play-circle', label: 'nav.live', path: '/tv/live' },
  { id: 'nav-library', icon: 'folder', label: 'pages.library.title', path: '/tv/library' },
  { id: 'nav-music', icon: 'music-2', label: 'nav.music', path: '/tv/music' },
  { id: 'nav-ktv', icon: 'music', label: 'pages.ktv.title', path: '/tv/ktv' },
  { id: 'nav-parse', icon: 'link', label: 'nav.parse', path: '/tv/parse' },
  { id: 'nav-history', icon: 'history', label: 'pages.moment.history.title', path: '/tv/history' },
  { id: 'nav-setting', icon: 'setting', label: 'nav.setting', path: '/tv/setting' },
];

const activeId = computed(() => {
  const path = route.path;
  if (path === '/tv') return 'nav-home';
  if (path === '/tv/film/detail') {
    const from = (route.query.from as string) || 'nav-film';
    // 播放记录进入的详情页 → 高亮播放记录，其余（首页/分类）→ 高亮影视
    if (from === 'history') return 'nav-history';
    return 'nav-film';
  }
  if (path === '/tv/history') return 'nav-history';
  if (path.startsWith('/tv/film')) return 'nav-film';
  if (path === '/tv/live') return 'nav-live';
  if (path === '/tv/library') return 'nav-library';
  if (path === '/tv/ktv') return 'nav-ktv';
  if (path === '/tv/music') return 'nav-music';
  if (path === '/tv/parse') return 'nav-parse';
  if (path === '/tv/setting') return 'nav-setting';
  return 'nav-home';
});

const go = (item: NavItem): void => {
  if (route.fullPath === item.path) return;
  router.push(item.path);
};

/** 切回桌面模式：移除 ?mode=tv 并定位到桌面首页 hash（#/film）后整页刷新（router 在创建时按 isTvMode() 选路由表，必须刷新） */
const goDesktop = (): void => {
  const { pathname } = window.location;
  const params = new URLSearchParams(window.location.search);
  params.delete('mode');
  const search = params.toString();
  // 同步主进程生效模式（内嵌渲染等行为与界面一致；刷新后 main.ts 也会再次上报）
  void bridge.notifyTvMode(false);
  window.location.href = `${pathname}${search ? `?${search}` : ''}#/film`;
};

/** 关机两步确认态：第一次点击进入待确认（3s 超时还原），再点执行（与 History 清空一致的交互模式） */
const shutdownConfirming = ref(false);
let shutdownTimer: number | undefined;

const resetShutdownConfirm = (): void => {
  shutdownConfirming.value = false;
  if (shutdownTimer !== undefined) {
    window.clearTimeout(shutdownTimer);
    shutdownTimer = undefined;
  }
};

const onShutdownClick = (): void => {
  if (!shutdownConfirming.value) {
    shutdownConfirming.value = true;
    shutdownTimer = window.setTimeout(resetShutdownConfirm, 3000);
    return;
  }
  resetShutdownConfirm();
  void bridge.systemShutdown();
};

/** 儿童模式快捷开关状态（60s 轮询同步，设置页改动后侧边栏随之刷新） */
const kidsMode = ref(false);
let kidsPollTimer: number | undefined;
const refreshKidsMode = async (): Promise<void> => {
  try {
    const resp = await fetchParentalStatus();
    kidsMode.value = !!resp?.data?.enabled;
  } catch {
    kidsMode.value = false;
  }
};

const toggleKidsMode = async (): Promise<void> => {
  if (!kidsMode.value) {
    // 开启直达（未设 PIN 时接口返回失败并提示）
    try {
      const resp = await setParentalEnabled(true);
      if (!resp?.success) {
        MessagePlugin.warning(
          resp?.message?.includes('pin') ? t('pages.setting.tv.parental.pinRequired') : t('common.fail'),
        );
        return;
      }
      kidsMode.value = true;
      MessagePlugin.success(t('pages.setting.tv.parental.enabledOn'));
    } catch (error) {
      MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
    }
    return;
  }
  // 退出需 PIN 校验：弹软键盘输 PIN
  kidsPinVisible.value = true;
};

const kidsPinVisible = ref(false);
const kidsPin = ref('');
const onKidsPinConfirm = async (value: string): Promise<void> => {
  kidsPinVisible.value = false;
  const input = String(value).trim();
  if (!/^\d{4,8}$/.test(input)) return;
  try {
    const resp = await verifyParentalPin(input);
    if (!resp?.success) {
      MessagePlugin.warning(t('pages.setting.tv.parental.pinWrong'));
      return;
    }
    await setParentalEnabled(false);
    kidsMode.value = false;
    MessagePlugin.success(t('common.success'));
  } catch (error) {
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

onMounted(() => {
  void refreshKidsMode();
  // 60s 轮询：设置页改动后侧边栏开关随之同步
  kidsPollTimer = window.setInterval(() => void refreshKidsMode(), 60_000);
});

/* ---------- 语音遥控全局意图（TvLayout 层职责：导航类） ---------- */
/** back=返回上一页 / home=回首页；播放控制类（暂停/音量）由 Player/Music 页监听 */
const onVoiceIntent = (event: Event): void => {
  const detail = (event as CustomEvent).detail as { kind?: string } | undefined;
  if (!detail) return;
  if (detail.kind === 'back') router.back();
  else if (detail.kind === 'home') router.push('/tv');
};
window.addEventListener('tv-voice-intent', onVoiceIntent);

onBeforeUnmount(() => {
  resetShutdownConfirm();
  if (kidsPollTimer !== undefined) window.clearInterval(kidsPollTimer);
  window.removeEventListener('tv-voice-intent', onVoiceIntent);
});
</script>
