/* eslint-disable simple-import-sort/imports */
import { createApp } from 'vue';

import { print as consolePrint } from '@/utils/console';
import { dom as initDom } from '@/utils/setup';
import { isTvMode } from '@/router';
import { focusableDirective } from '@/tv/focusableDirective';
import { installTvKeymap } from '@/tv/keymap';
import App from './App.vue';
import i18n from './locales';
import router from './router';
import { store } from './store';

import '@/style/index.less';
import 'tdesign-vue-next/es/style/index.css';

// TV 模式：加载主题 + 安装遥控器键码映射 + 监听返回事件
if (isTvMode()) {
  import('@/style/tv-theme.less');
  document.body.classList.add('tv-mode');
  installTvKeymap();
  // ESC/返回键触发 tv:back 事件（见 keymap.ts），执行路由后退
  window.addEventListener('tv:back', () => {
    if (router.currentRoute.value.path !== '/tv') {
      router.back();
    } else {
      router.push('/tv');
    }
  });
}

initDom();
consolePrint();

const app = createApp(App);
// 全局注册 v-focusable 指令（TV 页面焦点管理；桌面模式未使用不影响）
app.directive('focusable', focusableDirective);
app.use(store);
app.use(router);
app.use(i18n);

app.mount('#app').$nextTick(window.removeLoading);
