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

/** 切换到 TV 模式：URL 加 ?mode=tv 后整页刷新，router 按 isTvMode() 选择 TV 路由表 */
const goTv = () => {
  const { pathname, hash } = window.location;
  window.location.href = `${pathname}?mode=tv${hash}`;
};
</script>
<style lang="less" scoped></style>
