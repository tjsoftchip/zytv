/**
 * TV 浮层通用交互组合式函数。
 *
 * 统一三件套，消除各页面的重复样板：
 * - 打开/关闭浮层时在浮层元素与页面元素间移动焦点（focusTo）；
 * - 监听全局 tv:overlay-back（keymap 的 back 分派）触发 onClose 关闭浮层；
 * - 卸载时自动移除事件监听。
 *
 * 同页多个浮层各自调用一次即可：back 时各浮层的 onClose 都会被触发，
 * 与"一次关闭全部浮层"的旧行为一致。
 */
import type { Ref } from 'vue';
import { onBeforeUnmount, onMounted, watch } from 'vue';

import { focusTo } from './keymap';

export interface TvOverlayOptions {
  /** 浮层可见状态 */
  visible: Ref<boolean>;
  /** 浮层打开后聚焦的元素 id；不传则不动焦点（如打开侧需等待异步数据后再聚焦） */
  openedId?: string;
  /** 浮层关闭后焦点回落到的元素 id */
  closedId: string | (() => string);
  /** 收到 tv:overlay-back 时执行的关闭回调 */
  onClose?: () => void;
}

export function useTvOverlay({ visible, openedId, closedId, onClose }: TvOverlayOptions): void {
  const handler = (): void => onClose?.();
  onMounted(() => window.addEventListener('tv:overlay-back', handler));
  onBeforeUnmount(() => {
    window.removeEventListener('tv:overlay-back', handler);
    if (focusTimer !== undefined) {
      window.clearTimeout(focusTimer);
      focusTimer = undefined;
    }
  });

  /**
   * 带重试的聚焦：浮层 DOM（v-if）可能晚于本帧渲染，focusTo 对未注册 id 是 no-op，
   * 单次 requestAnimationFrame 会静默失败（如首页源弹窗 32 项列表异步渲染）。
   */
  let focusTimer: number | undefined;
  const FOCUS_RETRY_COUNT = 20;
  const FOCUS_RETRY_INTERVAL = 50;
  const focusWithRetry = (id: string): void => {
    if (focusTimer !== undefined) {
      window.clearTimeout(focusTimer);
      focusTimer = undefined;
    }
    let retry = 0;
    const attempt = (): void => {
      if (document.querySelector(`[data-focus-id="${id}"]`)) {
        focusTo(id);
        return;
      }
      retry += 1;
      if (retry < FOCUS_RETRY_COUNT) {
        focusTimer = window.setTimeout(attempt, FOCUS_RETRY_INTERVAL);
      } else {
        focusTimer = undefined;
      }
    };
    attempt();
  };

  watch(visible, (value) => {
    requestAnimationFrame(() => {
      if (value && openedId) focusWithRetry(openedId);
      else if (!value) focusTo(typeof closedId === 'function' ? closedId() : closedId);
    });
  });
}
