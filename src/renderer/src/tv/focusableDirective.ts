/**
 * TV 焦点管理 - Vue 指令封装
 *
 * 用法：<div v-focusable="{ id: 'item-0' }">...</div>
 * id 缺省时依次回退 data-focus-id 属性、随机生成 id。
 * 指令注册元素到焦点栈，卸载时自动注销。
 */

import type { Directive, DirectiveBinding } from 'vue';

import { registerFocusable } from './focus';

export interface FocusableBinding {
  id?: string;
}

const cleanupMap = new WeakMap<HTMLElement, () => void>();

export const focusableDirective: Directive<HTMLElement, FocusableBinding> = {
  mounted(el: HTMLElement, binding: DirectiveBinding<FocusableBinding>) {
    // 优先用绑定值，否则用 data-focus-id 属性，最后用 DOM 生成 id
    const id = binding.value?.id ?? el.dataset.focusId ?? `focus-${Math.random().toString(36).slice(2, 9)}`;
    el.dataset.focusId = id;
    el.tabIndex = -1; // 可编程聚焦，但不进 tab 链
    cleanupMap.set(el, registerFocusable(id, el));
  },

  updated(el: HTMLElement, binding: DirectiveBinding<FocusableBinding>) {
    const newId = binding.value?.id;
    const oldId = el.dataset.focusId;
    if (newId && newId !== oldId) {
      // id 变了，重新注册
      const cleanup = cleanupMap.get(el);
      cleanup?.();
      el.dataset.focusId = newId;
      cleanupMap.set(el, registerFocusable(newId, el));
    }
  },

  unmounted(el: HTMLElement) {
    const cleanup = cleanupMap.get(el);
    cleanup?.();
    cleanupMap.delete(el);
  },
};
