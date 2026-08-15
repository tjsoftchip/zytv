import componentsLocale from 'tdesign-vue-next/lib/locale/zh_CN';

import aigc from './aigc';
import common from './common';
import component from './component';
import media from './media';
import pages from './pages';
import system from './system';

export default {
  lang: '简体中文',
  aigc,
  common,
  component,
  componentsLocale,
  media,
  nav: {
    home: '首页',
    film: '影视',
    live: '直播',
    parse: '解析',
    setting: '设置',
    desktop: '桌面模式',
  },
  pages,
  system,
};
