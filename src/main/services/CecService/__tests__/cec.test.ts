import { Buffer } from 'node:buffer';

import { describe, expect, it } from 'vitest';

import { isRemoteDeviceName, mapEvdevKey, parseEvdevEvents } from '../keymap';

/** 构造一条 evdev EV_KEY 帧（type=1, code, value；24 字节小端，type/code/value 在 16/18/20） */
const keyFrame = (code: number, value: number): Buffer => {
  const buf = Buffer.alloc(24);
  buf.writeUInt16LE(1, 16); // EV_KEY
  buf.writeUInt16LE(code, 18);
  buf.writeInt32LE(value, 20);
  return buf;
};

describe('mapEvdevKey', () => {
  it('maps directional/confirm/back/menu/volume keycodes', () => {
    expect(mapEvdevKey(103, 1)).toBe('move-up'); // KEY_UP
    expect(mapEvdevKey(108, 1)).toBe('move-down'); // KEY_DOWN
    expect(mapEvdevKey(105, 1)).toBe('move-left'); // KEY_LEFT
    expect(mapEvdevKey(106, 1)).toBe('move-right'); // KEY_RIGHT
    expect(mapEvdevKey(28, 1)).toBe('confirm'); // KEY_ENTER
    expect(mapEvdevKey(14, 1)).toBe('back'); // KEY_BACKSPACE
    expect(mapEvdevKey(139, 1)).toBe('menu'); // KEY_MENU
    expect(mapEvdevKey(115, 1)).toBe('volume-up'); // KEY_VOLUMEUP
    expect(mapEvdevKey(114, 1)).toBe('volume-down'); // KEY_VOLUMEDOWN
  });

  it('maps common IR remote keycodes (IPTV 遥控补充键)', () => {
    expect(mapEvdevKey(50, 1)).toBe('menu'); // KEY_M（多数 IPTV 遥控的菜单键）
    expect(mapEvdevKey(102, 1)).toBe('menu'); // KEY_HOME 家
    expect(mapEvdevKey(111, 1)).toBe('back'); // KEY_DELETE 删除/退格
    expect(mapEvdevKey(113, 1)).toBe('volume-down'); // KEY_MUTE 静音
    expect(mapEvdevKey(402, 1)).toBe('move-up'); // KEY_CHANNELUP 频道+
    expect(mapEvdevKey(403, 1)).toBe('move-down'); // KEY_CHANNELDOWN 频道-
    expect(mapEvdevKey(104, 1)).toBe('move-up'); // KEY_PAGEUP 上一页
    expect(mapEvdevKey(109, 1)).toBe('move-down'); // KEY_PAGEDOWN 下一页
  });

  it('ignores key release (value 0) and unknown keycodes', () => {
    expect(mapEvdevKey(103, 0)).toBeNull();
    expect(mapEvdevKey(30, 1)).toBeNull(); // KEY_A
    expect(mapEvdevKey(1, 1)).toBeNull(); // KEY_ESC（未映射）
  });

  it('maps CEC power key to menu (唤出控制栏)', () => {
    expect(mapEvdevKey(116, 1)).toBe('menu'); // KEY_POWER
  });
});

describe('parseEvdevEvents', () => {
  it('parses a single EV_KEY frame from a 24-byte buffer', () => {
    const buf = keyFrame(103, 1);
    const { events, consumed } = parseEvdevEvents(buf);
    expect(consumed).toBe(24);
    expect(events).toEqual([{ type: 1, code: 103, value: 1 }]);
  });

  it('parses multiple frames and reports consumed bytes', () => {
    const buf = Buffer.concat([keyFrame(103, 1), keyFrame(106, 1)]);
    const { events, consumed } = parseEvdevEvents(buf);
    expect(consumed).toBe(48);
    expect(events).toEqual([
      { type: 1, code: 103, value: 1 },
      { type: 1, code: 106, value: 1 },
    ]);
  });

  it('leaves an incomplete trailing frame unconsumed', () => {
    const buf = Buffer.concat([keyFrame(28, 1), Buffer.alloc(10)]);
    const { events, consumed } = parseEvdevEvents(buf);
    expect(consumed).toBe(24);
    expect(events).toEqual([{ type: 1, code: 28, value: 1 }]);
  });

  it('skips EV_SYN frames and returns empty result for empty buffer', () => {
    const syn = Buffer.alloc(24); // type=0 EV_SYN
    expect(parseEvdevEvents(syn).events).toEqual([]);
    expect(parseEvdevEvents(Buffer.alloc(0))).toEqual({ events: [], consumed: 0 });
  });
});

describe('isRemoteDeviceName', () => {
  it('accepts CEC/IR remote device names', () => {
    expect(isRemoteDeviceName('CEC')).toBe(true);
    expect(isRemoteDeviceName('HDMI CEC Remote')).toBe(true);
    expect(isRemoteDeviceName('ir-keytable')).toBe(true);
    expect(isRemoteDeviceName('Amlogic CEC')).toBe(true);
    expect(isRemoteDeviceName('TOSHIBA Remote Control')).toBe(true);
  });

  it('rejects keyboards/mice/touchpads', () => {
    expect(isRemoteDeviceName('AT Translated Set 2 keyboard')).toBe(false);
    expect(isRemoteDeviceName('Logitech USB Receiver')).toBe(false);
    expect(isRemoteDeviceName('SynPS/2 TouchPad')).toBe(false);
    expect(isRemoteDeviceName('')).toBe(false);
  });
});
