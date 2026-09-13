/**
 * 遥控器 / CEC 按键 → 统一语义事件映射（M2b-2 纯逻辑层）。
 *
 * 与渲染层 TV keymap（src/renderer/src/tv/keymap.ts）产出同构的语义事件，
 * 但输入侧是物理按键码而非 DOM KeyboardEvent：
 * - evdev：Linux input-event 的 keycode（EV_KEY 值，与 /usr/include/linux/input-event-codes.h 一致）；
 * - libinput / 多数 USB-CEC 适配器把 CEC 键转成标准键盘码（方向键/Enter/Escape），
 *   这些键码在 evdev 与 Android DPAD 间存在重叠，这里按"优先 CEC 专用码、键盘码兜底"处理。
 *
 * 映射结果与 TvKeyEvent 一致（方向/确认/返回/菜单/音量），渲染层 dispatchTvKey 直接消费。
 */

import type { CecKeyEvent } from '@shared/types/cec';

/**
 * evdev keycode → 语义事件。
 * 依据 Linux input-event-codes.h：
 * - KEY_UP=103 / KEY_DOWN=108 / KEY_LEFT=105 / KEY_RIGHT=106（方向）
 * - KEY_ENTER=28（确认）/ KEY_BACKSPACE=14（返回）
 * - KEY_MENU=139 / KEY_M=50（菜单：多数 IPTV 红外遥控用 KEY_M 而非 KEY_MENU）
 * - KEY_HOME=102（家 → 菜单：呼出频道列表/控制栏）
 * - KEY_VOLUMEUP=115 / KEY_VOLUMEDOWN=114（专用音量）
 * - KEY_MUTE=113（静音 → 映射为音量下，TV keymap 无 mute 语义）
 * - KEY_POWER=116（开机/待机：CEC 遥控常用电源键唤醒，映射为菜单键唤起控制栏）
 * - KEY_DELETE=111（删除 → 返回：IPTV 遥控的删除/退格语义）
 * - KEY_CHANNELUP=402 / KEY_CHANNELDOWN=403、KEY_PAGEUP=104 / KEY_PAGEDOWN=109
 *   （频道±/翻页 → 上下：播放页切频道、列表页移动焦点，与 tvbox 语义一致）
 */
const EVDEV_KEY_MAP: Record<number, CecKeyEvent> = {
  103: 'move-up',
  108: 'move-down',
  105: 'move-left',
  106: 'move-right',
  28: 'confirm',
  14: 'back',
  139: 'menu',
  50: 'menu',
  102: 'menu',
  115: 'volume-up',
  114: 'volume-down',
  113: 'volume-down',
  116: 'menu',
  111: 'back',
  402: 'move-up',
  403: 'move-down',
  104: 'move-up',
  109: 'move-down',
};

/** 遥控/CEC 设备名关键词（包含即候选；排除键盘/鼠标类） */
const REMOTE_NAME_RE = /cec|remote|rc-|ir\d?[- ]|amlogic|rockchip|rk\d{2}|droid|tv-box/i;
const EXCLUDE_NAME_RE = /keyboard|mouse|touchpad|trackpad|gamepad|joystick|hid /i;

/**
 * 判断设备名是否候选遥控/CEC 设备（sysfs 输入设备名）。
 * 导出供单测：纯字符串匹配。
 */
export function isRemoteDeviceName(name: string): boolean {
  if (!name) return false;
  return REMOTE_NAME_RE.test(name) && !EXCLUDE_NAME_RE.test(name);
}

/**
 * 按 evdev keycode 映射语义事件。
 * @param key input-event 的 value（EV_KEY  keycode）
 * @param value 0=按下 1=自动重复 2=松开；非 0（按下/重复）才产出事件
 */
export function mapEvdevKey(key: number, value: number): CecKeyEvent | null {
  if (value === 0) return null;
  return EVDEV_KEY_MAP[key] ?? null;
}

/** evdev 解析出的一个按键帧 */
export interface IEvdevKey {
  type: number;
  code: number;
  value: number;
}

/** parseEvdevEvents 返回值：已解析事件 + 已消费的字节数（不足一帧的尾缀留待下次拼接） */
export interface IEvdevParseResult {
  events: IEvdevKey[];
  consumed: number;
}

/** evdev 帧布局（64 位 Linux）：前 16 字节 timeval，之后 type(u16)/code(u16)/value(i32) */
const EV_OFFSET_TYPE = 16;
const EV_OFFSET_CODE = 18;
const EV_OFFSET_VALUE = 20;

/**
 * 解析 evdev 事件头：从 Uint8Array 缓冲区按固定 24 字节帧解析 (time, type, code, value)。
 * struct input_event { struct timeval time; __u16 type; __u16 code; __s32 value; } = 16+2+2+4 = 24 字节
 * （little-endian；映射不依赖时间戳，只取 type/code/value）。
 *
 * @param buf 原始字节（可能含 0..N 帧；不足一帧的尾缀不消费，由调用方留待下次拼接）
 */
export function parseEvdevEvents(buf: Uint8Array): IEvdevParseResult {
  const FRAME = 24;
  const events: IEvdevKey[] = [];
  const consumed = buf.length - (buf.length % FRAME);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let offset = 0; offset + FRAME <= buf.length; offset += FRAME) {
    const type = view.getUint16(offset + EV_OFFSET_TYPE, true);
    const code = view.getUint16(offset + EV_OFFSET_CODE, true);
    const value = view.getInt32(offset + EV_OFFSET_VALUE, true);
    // EV_SYN=0 同步事件仅作边界，不产出按键；只取 EV_KEY=1
    if (type === 1) events.push({ type, code, value });
  }
  return { events, consumed };
}
