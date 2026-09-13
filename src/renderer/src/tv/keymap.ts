/**
 * TV 遥控器键码映射 + 全局键盘事件转换器
 *
 * 将遥控器/键盘事件统一转换为方向移动、确认、返回三类语义事件。
 * TV 模式为独立入口（URL ?mode=tv，切回桌面走整页刷新），因此在应用启动时
 * 于 main.ts 调用 installTvKeymap() 安装一次即可，随进程生命周期存续。
 */

import { getMusicPlayerStore } from '@/store/modules/musicPlayer';

import { getActiveEl, moveFocus, setActive } from './focus';
import { adjustTvVolume } from './volume';

/** 语义事件类型 */
export type TvKeyEvent =
  | 'move-up'
  | 'move-down'
  | 'move-left'
  | 'move-right'
  | 'confirm'
  | 'back'
  | 'menu'
  | 'volume-up'
  | 'volume-down';

/** 键码 → 语义事件映射表 */
const KEY_MAP: Record<string, TvKeyEvent> = {
  // 方向键
  ArrowUp: 'move-up',
  ArrowDown: 'move-down',
  ArrowLeft: 'move-left',
  ArrowRight: 'move-right',

  // 确认键（Enter / 遥控 OK / 空格常用于播放暂停）
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  Space: 'confirm',

  // 返回键
  Escape: 'back',
  Backspace: 'back',

  // 菜单键（Android KEYCODE_MENU=82 / 键盘 M）
  KeyM: 'menu',
  ContextMenu: 'menu',

  // 专用音量键（tvbox 式：音量不占用方向键）
  VolumeUp: 'volume-up',
  VolumeDown: 'volume-down',

  // Android TV 遥控器键码（via USB/蓝牙遥控器映射为键盘事件时）
  // KEYCODE_DPAD_UP=19, DOWN=20, LEFT=21, RIGHT=22, CENTER=23, BACK=4
  // KEYCODE_VOLUME_UP=24, VOLUME_DOWN=25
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
  if (key === 'Enter' || key === ' ') return 'confirm';
  if (key === 'Escape' || key === 'Back') return 'back';
  if (key === 'm' || key === 'M') return 'menu';
  if (key === 'AudioVolumeUp' || key === 'VolumeUp') return 'volume-up';
  if (key === 'AudioVolumeDown' || key === 'VolumeDown') return 'volume-down';
  return null;
}

/** 语义事件回调签名 */
export type TvKeyHandler = (event: TvKeyEvent, raw: KeyboardEvent) => void;

let activeHandler: TvKeyHandler | null = null;
let installed = false;

/** 默认处理器：方向键移动焦点，确认激活元素，返回触发历史后退 */
export const defaultTvKeyHandler: TvKeyHandler = (event, raw) => {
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
      // 有浮层/面板时先关闭它，否则交给路由层的 back 逻辑处理
      raw.preventDefault();
      if (document.body.querySelector('.tv-overlay, .tv-episode-panel')) {
        window.dispatchEvent(new CustomEvent('tv:overlay-back'));
      } else {
        window.dispatchEvent(new CustomEvent('tv:back'));
      }
      break;
    case 'menu':
      // 菜单键默认行为与确认一致（激活当前焦点元素）
      getActiveEl()?.click();
      raw.preventDefault();
      break;
    case 'volume-up':
    case 'volume-down': {
      // 专用音量键：调节全局音量并弹出音量 OSD（全页面生效）
      const next = adjustTvVolume(event === 'volume-up' ? 0.05 : -0.05);
      syncMusicVolume(next);
      raw.preventDefault();
      break;
    }
  }
};

/**
 * 音乐正在播放时（TV 全局 audio 常驻 App 根部，跨页面不断播），
 * 遥控音量键同时联动音乐音量，避免"OSD 变了、声音没变"。
 */
function syncMusicVolume(volume: number): void {
  try {
    const music = getMusicPlayerStore();
    if (music.audioUrl || music.isPlaying) music.volume = volume;
  } catch {
    /* store 未初始化时忽略 */
  }
}

/** 替换当前按键处理器（页面可安装自定义遥控逻辑，如播放页），返回还原函数 */
export function setTvKeyHandler(handler: TvKeyHandler): () => void {
  const previous = activeHandler ?? defaultTvKeyHandler;
  activeHandler = handler;
  return () => {
    activeHandler = previous;
  };
}

/** 注入外部语义事件（手机遥控 WS 等）：转发给当前激活处理器（页面自定义或默认） */
export function dispatchTvKey(event: TvKeyEvent): void {
  const raw = { preventDefault: () => {}, key: '', code: '' } as unknown as KeyboardEvent;
  activeHandler?.(event, raw);
}

function keydownListener(event: KeyboardEvent): void {
  const tvKey = toTvKey(event);
  if (tvKey === null) return;

  const target = event.target as HTMLElement | null;
  const inInput = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

  // 输入框内：方向键仍触发焦点移动（TV 遥控器导航优先，可将焦点移出输入框）
  if (inInput && ['move-up', 'move-down', 'move-left', 'move-right'].includes(tvKey)) {
    activeHandler?.(tvKey, event);
    event.stopPropagation();
    return;
  }

  // 输入框内：字母/数字/Enter 等交给 input 自身处理（输入文字、触发搜索）
  if (inInput && tvKey !== 'back') return;

  // 输入框内：物理 Backspace 交给 input 自身删除字符，只有 Escape/遥控返回才交给处理器
  if (inInput && tvKey === 'back' && event.key === 'Backspace') return;

  activeHandler?.(tvKey, event);
  event.stopPropagation();
}

/** 安装 TV 键盘映射（应用启动时调用一次），返回卸载函数 */
export function installTvKeymap(handler: TvKeyHandler = defaultTvKeyHandler): () => void {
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
