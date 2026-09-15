<template>
  <div class="quick-menu__tv">
    <t-button theme="default" shape="square" class="btn" @click="goTv">
      <template #icon><desktop-icon /></template>
    </t-button>
  </div>
</template>
<script setup lang="ts">
defineOptions({
  name: 'QuickMenuTv',
});

import { DesktopIcon } from 'tdesign-icons-vue-next';

import { bridge } from '@/utils/bridge';

/** 切换到 TV 模式：URL 加 ?mode=tv 并定位到 TV 首页 hash（#/tv），整页刷新后 router 按 isTvMode() 选 TV 路由表 */
const goTv = () => {
  const { pathname } = window.location;
  const params = new URLSearchParams(window.location.search);
  params.set('mode', 'tv');
  // 同步主进程生效模式（内嵌渲染等行为与界面一致；刷新后 main.ts 也会再次上报）
  void bridge.notifyTvMode(true);
  window.location.href = `${pathname}?${params.toString()}#/tv`;
};
</script>
<style lang="less" scoped></style>
