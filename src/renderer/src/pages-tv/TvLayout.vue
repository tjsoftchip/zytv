<template>
  <div class="tv-shell">
    <aside class="tv-sidebar">
      <div class="tv-sidebar__logo">TVBox</div>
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
      <div class="tv-sidebar__foot"><t-icon name="control-platform" /> 遥控器 · OK 确认 / 返回退出</div>
      <!-- 桌面模式切换：移除 ?mode=tv 整页刷新，router 按 isTvMode() 切回桌面路由表 -->
      <div v-focusable="{ id: 'nav-desktop' }" class="tv-nav-item" @click="goDesktop">
        <t-icon name="desktop" />
        <span>{{ t('nav.desktop') }}</span>
      </div>
    </aside>

    <main class="tv-content">
      <router-view />
    </main>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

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
  { id: 'nav-history', icon: 'history', label: 'pages.moment.history.title', path: '/tv/history' },
  { id: 'nav-live', icon: 'play-circle', label: 'nav.live', path: '/tv/live' },
  { id: 'nav-parse', icon: 'link', label: 'nav.parse', path: '/tv/parse' },
  { id: 'nav-setting', icon: 'setting', label: 'nav.setting', path: '/tv/setting' },
];

const activeId = computed(() => {
  const path = route.path;
  if (path === '/tv') return 'nav-home';
  if (path === '/tv/film/detail') {
    const from = (route.query.from as string) || 'nav-home';
    // 播放记录进入的详情页 → 高亮播放记录
    if (from === 'history') return 'nav-history';
    return 'nav-home';
  }
  if (path === '/tv/history') return 'nav-history';
  if (path === '/tv/live') return 'nav-live';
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
  window.location.href = `${pathname}${search ? `?${search}` : ''}#/film`;
};
</script>
