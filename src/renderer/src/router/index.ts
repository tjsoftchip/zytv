import type { RouteRecordRaw } from 'vue-router';
import { createRouter, createWebHashHistory } from 'vue-router';

// 导入homepage相关固定路由
const homepageModules = import.meta.glob('./modules/**/homepage.ts', { eager: true });
// 导入 TV 模式路由
const tvModules = import.meta.glob('./modules/tv.ts', { eager: true });

// 其他固定路由
const defaultRouterList: Array<any> = [];

// 存放固定路由
export const homepageRouterList: Array<RouteRecordRaw> = mapModuleRouterList(homepageModules);
export const tvRouterList: Array<RouteRecordRaw> = mapModuleRouterList(tvModules);

export const allRoutes = [...homepageRouterList, ...defaultRouterList];

// 固定路由模块转换为路由
// 关于单层路由，meta 中设置 { single: true } 即可为单层路由，{ hidden: true } 即可在侧边栏隐藏该路由
export function mapModuleRouterList(modules: Record<string, unknown>): Array<RouteRecordRaw> {
  const routerList: Array<RouteRecordRaw> = [];
  Object.keys(modules).forEach((key) => {
    // @ts-expect-error 类型“{}”上不存在属性“default”。ts(2339)
    const mod = modules[key]?.default || {};
    const modList = Array.isArray(mod) ? [...mod] : [mod];
    routerList.push(...modList);
  });
  return routerList;
}

export const getActive = (maxLevel: number = 4): string => {
  // 非组件内调用必须通过Router实例获取当前路由
  const route = router.currentRoute.value;

  if (!route.path) {
    return '';
  }

  return route.path
    .split('/')
    .filter((_item: string, index: number) => index <= maxLevel && index > 0)
    .map((item: string) => `/${item}`)
    .join('');
};

/**
 * TV 模式判定：URL 带 ?mode=tv 时返回 true。
 * router 创建时根据此值决定用桌面路由还是 TV 路由。
 */
export function isTvMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('mode') === 'tv';
}

const router = createRouter({
  history: createWebHashHistory(),
  routes: isTvMode() ? tvRouterList : allRoutes,
  scrollBehavior() {
    return {
      el: '#app',
      top: 0,
      behavior: 'smooth',
    };
  },
});

export default router;
