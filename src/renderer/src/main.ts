/* eslint-disable simple-import-sort/imports */
import { createApp } from 'vue';

import { print as consolePrint } from '@/utils/console';
import { dom as initDom } from '@/utils/setup';
import { IPC_CHANNEL } from '@shared/config/ipcChannel';
import { isTvMode } from '@/router';
import { bridge } from '@/utils/bridge';
import { focusableDirective } from '@/tv/focusableDirective';
import { installTvKeymap } from '@/tv/keymap';
import { startRemoteControl } from '@/tv/remote';
import App from './App.vue';
import i18n from './locales';
import router from './router';
import { store } from './store';

import '@/style/index.less';
import 'tdesign-vue-next/es/style/index.css';

// 初始上报当前界面模式（TV/桌面）：主进程据此判定生效模式（内嵌渲染等），
// 与启动方式（dev/dev:tv/打包后手动切 TV）无关
void bridge.notifyTvMode(isTvMode());

// TV 模式：加载主题 + 安装遥控器键码映射 + 监听返回事件
if (isTvMode()) {
  import('@/style/tv-theme.less');
  document.body.classList.add('tv-mode');
  installTvKeymap();
  // 手机遥控 WS 客户端（M2b-1）：手机扫码后按键/文本经服务端中继到这里。
  // CEC/红外遥控（M2b-2）按键也复用该通道（主进程 cecService → RemoteControlService pushTvKey）。
  startRemoteControl();
  // DLNA 收端（M2b-3）：手机投屏到达 → 打开播放页（?url 直链兜底会话）
  window.electron?.ipcRenderer.on(IPC_CHANNEL.DLNA_RECEIVED, (_event, payload: { url?: string }) => {
    const url = payload?.url;
    if (!url) return;
    router.push({ path: '/tv/player', query: { url: encodeURIComponent(url), type: 'parse' } });
  });
  // ESC/返回键触发 tv:back 事件（见 keymap.ts），执行路由后退；已在 TV 首页时忽略
  window.addEventListener('tv:back', () => {
    if (router.currentRoute.value.path !== '/tv') {
      router.back();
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
