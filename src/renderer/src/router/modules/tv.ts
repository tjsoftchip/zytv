import type { RouteRecordRaw } from 'vue-router';

/**
 * TV 模式路由表
 *
 * 入口判定：URL 带 ?mode=tv 时，router/index.ts 的 isTvMode 返回 true，
 * 用 tvRoutes 替代桌面 routes。
 *
 * TV 路由不使用 Layout（桌面侧边栏），而是独立全屏布局。
 */
export const tvRoutes: RouteRecordRaw[] = [
  // 根路径重定向到 TV 首页：URL 带 ?mode=tv 且 hash 为空时（路径 /），
  // 不重定向会报 "No match found for location with path /" 白屏
  {
    path: '/',
    redirect: '/tv',
  },
  {
    path: '/tv',
    name: 'TvHome',
    component: () => import('@/pages-tv/Home.vue'),
  },
  {
    path: '/tv/film',
    name: 'TvFilm',
    component: () => import('@/pages-tv/Film.vue'),
  },
  {
    path: '/tv/film/list',
    name: 'TvList',
    component: () => import('@/pages-tv/List.vue'),
  },
  {
    path: '/tv/film/detail',
    name: 'TvDetail',
    component: () => import('@/pages-tv/Detail.vue'),
  },
  {
    path: '/tv/player',
    name: 'TvPlayer',
    component: () => import('@/pages-tv/Player.vue'),
  },
  {
    path: '/tv/live',
    name: 'TvLive',
    component: () => import('@/pages-tv/Live.vue'),
  },
  {
    path: '/tv/parse',
    name: 'TvParse',
    component: () => import('@/pages-tv/Parse.vue'),
  },
  {
    path: '/tv/setting',
    name: 'TvSetting',
    component: () => import('@/pages-tv/Setting.vue'),
  },
];
