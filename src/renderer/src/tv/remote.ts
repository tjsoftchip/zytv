import { ORIGIN } from '@shared/config/env';

import type { TvKeyEvent } from './keymap';
import { dispatchTvKey } from './keymap';

/**
 * TV 端手机遥控 WS 客户端（M2b-1）：
 * - role=tv 长连 Fastify /remote/ws（令牌来自 GET /remote/session，随服务端轮换重连）；
 * - key 事件 → dispatchTvKey 注入当前激活的 TV keymap 处理器；
 * - text 事件 → 逐字符合成可打印 keydown（TvSoftKeyboard 等经全局 keydown 捕获输入）。
 */
const KEY_SET: ReadonlySet<string> = new Set([
  'move-up',
  'move-down',
  'move-left',
  'move-right',
  'confirm',
  'back',
  'menu',
  'volume-up',
  'volume-down',
]);

let ws: WebSocket | null = null;
let reconnectTimer: number | undefined;
let stopped = true;

const wsBase = (): string => {
  const base = new URL(ORIGIN);
  return `${base.protocol === 'https:' ? 'wss:' : 'ws:'}//${base.host}`;
};

const scheduleReconnect = (): void => {
  if (stopped || reconnectTimer !== undefined) return;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = undefined;
    void connect();
  }, 3000);
};

const handleMessage = (data: string): void => {
  let msg: { t?: string; k?: unknown; v?: unknown };
  try {
    msg = JSON.parse(data);
  } catch {
    return;
  }
  if (msg?.t === 'key' && typeof msg.k === 'string' && KEY_SET.has(msg.k)) {
    dispatchTvKey(msg.k as TvKeyEvent);
    return;
  }
  if (msg?.t === 'text' && typeof msg.v === 'string') {
    typeRemoteText(msg.v);
  }
};

/** 文本注入：逐字符合成 keydown 事件（软键盘打开时被全局监听捕获） */
const typeRemoteText = (text: string): void => {
  for (const ch of text) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
  }
};

const connect = async (): Promise<void> => {
  if (stopped) return;
  try {
    const resp = await fetch(`${ORIGIN}/remote/session`);
    const json: { data?: { wsUrl?: string } } = (await resp.json()) as { data?: { wsUrl?: string } };
    const wsUrl = json?.data?.wsUrl ?? '';
    if (!wsUrl) throw new Error('no remote session');
    ws = new WebSocket(`${wsBase()}${wsUrl.startsWith('/') ? wsUrl : `/${wsUrl}`}`);
    ws.onopen = () => {
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }
    };
    ws.onmessage = (ev) => handleMessage(String(ev.data));
    ws.onclose = () => scheduleReconnect();
    ws.onerror = () => {
      try {
        ws?.close();
      } catch {
        // 忽略
      }
    };
  } catch {
    scheduleReconnect();
  }
};

/** 启动手机遥控客户端（TV 模式入口调用一次） */
export const startRemoteControl = (): void => {
  stopped = false;
  void connect();
};

/** 停止并断开（应用退出/切回桌面模式） */
export const stopRemoteControl = (): void => {
  stopped = true;
  if (reconnectTimer !== undefined) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
  }
  try {
    ws?.close();
  } catch {
    // 忽略
  }
  ws = null;
};
