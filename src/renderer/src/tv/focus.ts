/**
 * TV 焦点管理基础设施 - 焦点栈与导航核心
 *
 * 维护一个可焦点元素的双向链表，支持方向键移动、确认激活、返回上一级。
 * 不依赖第三方库，避免引入额外 npm 依赖与 patches 管理成本。
 */

import { reactive, readonly } from 'vue';

export interface FocusableItem {
  id: string;
  el: HTMLElement;
  /** 用于空间导航的矩形位置 */
  rect: DOMRect;
}

interface FocusState {
  /** 当前激活的焦点元素 id */
  activeId: string | null;
  /** 已注册的可焦点元素，按注册顺序 */
  items: Map<string, FocusableItem>;
}

const state = reactive<FocusState>({
  activeId: null,
  items: new Map(),
});

export const focusState = readonly(state);

let nextSeq = 0;
const seqById = new Map<string, number>();

/** 焦点作用域：浮层/面板内的元素自成一组，方向键导航互不串扰 */
const SCOPE_SELECTOR = '.tv-overlay, .tv-episode-panel';

function scopeOf(el: HTMLElement | null): HTMLElement | null {
  return el ? (el.closest<HTMLElement>(SCOPE_SELECTOR) ?? null) : null;
}

/** 注册一个可焦点元素，返回注销函数 */
export function registerFocusable(id: string, el: HTMLElement): () => void {
  state.items.set(id, {
    id,
    el,
    rect: el.getBoundingClientRect(),
  });
  seqById.set(id, nextSeq++);

  // 首个注册元素自动获得焦点
  if (state.activeId === null) {
    state.activeId = id;
    applyFocus(id);
  }

  return () => {
    state.items.delete(id);
    seqById.delete(id);
    if (state.activeId === id) {
      state.activeId = null;
    }
  };
}

/** 设置当前激活焦点 */
export function setActive(id: string): void {
  if (!state.items.has(id)) return;
  state.activeId = id;
  applyFocus(id);
}

/** 清空焦点栈（页面卸载时用） */
export function clearFocus(): void {
  state.activeId = null;
  state.items.clear();
  seqById.clear();
}

/**
 * 按方向键移动焦点。
 * 策略：在所有候选元素中，找出"位于当前焦点该方向一侧"且"垂直/水平距离最小"的元素。
 * 这是 Kodi/D-pad 导航的经典贪心算法，比 DOM 原生 focus 焙点更符合 TV 直觉。
 */
export function moveFocus(direction: 'up' | 'down' | 'left' | 'right'): boolean {
  if (state.activeId === null) {
    // 无焦点时，激活第一个元素
    const first = Array.from(state.items.keys())[0];
    if (first) setActive(first);
    return !!first;
  }

  const current = state.items.get(state.activeId);
  if (!current) return false;

  // 实时刷新当前焦点元素的矩形，避免用注册时的过期快照
  // （控制栏显示/换行布局后，注册时拍摄的 rect 可能已经失效）
  current.rect = current.el.getBoundingClientRect();
  const curRect = current.rect;
  const curScope = scopeOf(current.el);
  const candidates: Array<{ id: string; distance: number }> = [];

  for (const [id, item] of state.items) {
    if (id === state.activeId) continue;
    // 只在与当前焦点同一作用域内移动（浮层隔离、页面隔离）
    if (scopeOf(item.el) !== curScope) continue;

    // 实时刷新候选元素的矩形，避免用注册时的过期快照
    // （控制栏显示/换行布局后，注册时拍摄的 rect 可能已经失效）
    item.rect = item.el.getBoundingClientRect();
    const r = item.rect;

    // 判断目标是否在指定方向上
    let aligned: boolean;
    let primary: number; // 主轴距离
    let secondary: number; // 垂直轴偏移

    switch (direction) {
      case 'up':
        aligned = r.bottom <= curRect.top;
        primary = curRect.top - r.bottom;
        secondary = Math.abs(r.left + r.width / 2 - (curRect.left + curRect.width / 2));
        break;
      case 'down':
        aligned = r.top >= curRect.bottom;
        primary = r.top - curRect.bottom;
        secondary = Math.abs(r.left + r.width / 2 - (curRect.left + curRect.width / 2));
        break;
      case 'left':
        aligned = r.right <= curRect.left;
        primary = curRect.left - r.right;
        secondary = Math.abs(r.top + r.height / 2 - (curRect.top + curRect.height / 2));
        break;
      case 'right':
        aligned = r.left >= curRect.right;
        primary = r.left - curRect.right;
        secondary = Math.abs(r.top + r.height / 2 - (curRect.top + curRect.height / 2));
        break;
    }

    if (!aligned) continue;

    // 综合距离：主轴权重 1.0，垂直轴权重 0.5（允许轻微错位列）
    const distance = primary + secondary * 0.5;
    candidates.push({ id, distance });
  }

  if (candidates.length === 0) return false;

  candidates.sort((a, b) => a.distance - b.distance);
  setActive(candidates[0].id);
  return true;
}

/** 当前已加高亮类的元素（用于切换时移除） */
let focusedEl: HTMLElement | null = null;

function applyFocus(id: string): void {
  const item = state.items.get(id);
  if (!item) return;

  // 移除旧焦点高亮，添加新焦点高亮（.tv-focused 样式见 tv-theme.less）
  focusedEl?.classList.remove('tv-focused');
  item.el.classList.add('tv-focused');
  focusedEl = item.el;

  item.el.focus();
  item.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/** 获取当前焦点元素 */
export function getActiveEl(): HTMLElement | null {
  if (state.activeId === null) return null;
  return state.items.get(state.activeId)?.el ?? null;
}
