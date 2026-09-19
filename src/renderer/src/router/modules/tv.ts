import type { RouteRecordRaw } from 'vue-router';

/**
 * TV 模式路由表
 *
 * 入口判定：URL 带 ?mode=tv 时，router/index.ts 的 isTvMode 返回 true，
 * 用 tvRoutes 替代桌面 routes。
 *
 * TV 路由使用独立的 TvLayout（左侧导航栏），播放页为全屏独立路由。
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
    component: () => import('@/pages-tv/TvLayout.vue'),
    children: [
      {
        path: '',
        name: 'TvHome',
        component: () => import('@/pages-tv/Home.vue'),
      },
      {
        path: 'film',
        redirect: '/tv/film/list',
      },
      {
        path: 'film/list',
        name: 'TvList',
        component: () => import('@/pages-tv/List.vue'),
      },
      {
        path: 'film/detail',
        name: 'TvDetail',
        component: () => import('@/pages-tv/Detail.vue'),
      },
      {
        path: 'live',
        name: 'TvLive',
        component: () => import('@/pages-tv/Live.vue'),
      },
      {
        path: 'library',
        name: 'TvLibrary',
        component: () => import('@/pages-tv/Library.vue'),
      },
      {
        path: 'ktv',
        name: 'TvKtv',
        component: () => import('@/pages-tv/Ktv.vue'),
      },
      {
        path: 'history',
        name: 'TvHistory',
        component: () => import('@/pages-tv/History.vue'),
      },
      {
        path: 'subscribe',
        name: 'TvSubscribe',
        component: () => import('@/pages-tv/Subscribe.vue'),
      },
      {
        path: 'score-rank',
        name: 'TvScoreRank',
        component: () => import('@/pages-tv/ScoreRank.vue'),
      },
      {
        path: 'parse',
        name: 'TvParse',
        component: () => import('@/pages-tv/Parse.vue'),
      },
      {
        path: 'music',
        name: 'TvMusic',
        component: () => import('@/pages-tv/Music.vue'),
      },
      {
        path: 'setting',
        name: 'TvSetting',
        component: () => import('@/pages-tv/Setting.vue'),
      },
    ],
  },
  {
    path: '/tv/player',
    name: 'TvPlayer',
    component: () => import('@/pages-tv/Player.vue'),
  },
  // 音乐播放控制页：全屏独立路由（不挂 TvLayout，与控制页/歌词全屏展示）
  {
    path: '/tv/music/player',
    name: 'TvMusicPlayer',
    component: () => import('@/pages-tv/MusicPlayer.vue'),
  },
  // KTV 播放页：全屏独立路由（不挂 TvLayout，避免左侧导航栏占位导致无法全屏）
  {
    path: '/tv/ktv/player',
    name: 'TvKtvPlayer',
    component: () => import('@/pages/ktv/player.vue'),
  },
];
