/**
 * TV 遥控器键码映射 + 全局键盘事件转换器
 *
 * 将遥控器/键盘事件统一转换为方向移动、确认、返回三类语义事件。
 * 在 TV 模式入口（router 切到 pages-tv 后）调用 installTvKeymap() 启用，
 * 切回桌面模式调用 uninstallTvKeymap() 关闭。
 */

import { getActiveEl, moveFocus, setActive } from './focus';

/** 语义事件类型 */
export type TvKeyEvent = 'move-up' | 'move-down' | 'move-left' | 'move-right' | 'confirm' | 'back';

/** 键码 → 语义事件映射表 */
const KEY_MAP: Record<string, TvKeyEvent> = {
  // 方向键
  ArrowUp: 'move-up',
  ArrowDown: 'move-down',
  ArrowLeft: 'move-left',
  ArrowRight: 'move-right',

  // 确认键
  Enter: 'confirm',
  NumpadEnter: 'confirm',

  // 返回键
  Escape: 'back',
  Backspace: 'back',

  // Android TV 遥控器键码（via USB/蓝牙遥控器映射为键盘事件时）
  // KEYCODE_DPAD_UP=19, DOWN=20, LEFT=21, RIGHT=22, CENTER=23, BACK=4
  // 浏览器层面通常已经转成 ArrowUp 等，这里保留数字键码兜底
};

/** 把 raw KeyboardEvent 转成语义事件，无法识别返回 null */
function toTvKey(event: KeyboardEvent): TvKeyEvent | null {
  // 先按 event.code 精确匹配
  if (KEY_MAP[event.code]) return KEY_MAP[event.code];
  // 再按 event.key 兜底
  const key = event.key;
  if (key === 'ArrowUp') return 'move-up';
  if (key === 'ArrowDown') return 'move-down';
  if (key === 'ArrowLeft') return 'move-left';
  if (key === 'ArrowRight') return 'move-right';
  if (key === 'Enter') return 'confirm';
  if (key === 'Escape' || key === 'Back') return 'back';
  return null;
}

/** 语义事件回调签名 */
export type TvKeyHandler = (event: TvKeyEvent, raw: KeyboardEvent) => void;

let activeHandler: TvKeyHandler | null = null;
let installed = false;

/** 默认处理器：方向键移动焦点，确认激活元素，返回触发历史后退 */
const defaultHandler: TvKeyHandler = (event, raw) => {
  switch (event) {
    case 'move-up':
      moveFocus('up');
      raw.preventDefault();
      break;
    case 'move-down':
      moveFocus('down');
      raw.preventDefault();
      break;
    case 'move-left':
      moveFocus('left');
      raw.preventDefault();
      break;
    case 'move-right':
      moveFocus('right');
      raw.preventDefault();
      break;
    case 'confirm': {
      const el = getActiveEl();
      if (el) {
        // 优先触发 click，其次 submit
        el.click();
      }
      raw.preventDefault();
      break;
    }
    case 'back':
      // 交给路由层的 back 逻辑处理，这里只阻止默认后退
      raw.preventDefault();
      window.dispatchEvent(new CustomEvent('tv:back'));
      break;
  }
};

function keydownListener(event: KeyboardEvent): void {
  const tvKey = toTvKey(event);
  if (tvKey === null) return;

  const target = event.target as HTMLElement | null;
  const inInput = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

  // 输入框内：方向键仍触发焦点移动（TV 遥控器导航优先，可将焦点移出输入框）
  if (inInput && ['move-up', 'move-down', 'move-left', 'move-right'].includes(tvKey)) {
    activeHandler?.(tvKey, event);
    return;
  }

  // 输入框内：字母/数字/Enter 等交给 input 自身处理（输入文字、触发搜索）
  if (inInput && tvKey !== 'back') return;

  activeHandler?.(tvKey, event);
}

/** 安装 TV 键盘映射，返回卸载函数 */
export function installTvKeymap(handler: TvKeyHandler = defaultHandler): () => void {
  if (installed) return () => uninstallTvKeymap();
  activeHandler = handler;
  window.addEventListener('keydown', keydownListener, { capture: true });
  installed = true;
  return () => uninstallTvKeymap();
}

/** 卸载 TV 键盘映射 */
export function uninstallTvKeymap(): void {
  if (!installed) return;
  window.removeEventListener('keydown', keydownListener, { capture: true } as EventListenerOptions);
  activeHandler = null;
  installed = false;
}

/** 工具：把焦点移到指定 id（供页面初始化时定位首项） */
export function focusTo(id: string): void {
  setActive(id);
}
