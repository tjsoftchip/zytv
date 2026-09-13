/**
 * CEC/红外遥控 → 统一按键语义事件（M2b-2）。
 *
 * 主进程 CecService 从 CEC/遥控输入设备（evdev）捕获按键后，映射为这里的语义事件，
 * 经 IPC 转发给渲染层，最终交给 TV keymap（src/renderer/src/tv/keymap.ts）的
 * dispatchTvKey 处理。本集合是 TvKeyEvent 的子集（方向/确认/返回/菜单/音量）。
 */
export type CecKeyEvent =
  | 'move-up'
  | 'move-down'
  | 'move-left'
  | 'move-right'
  | 'confirm'
  | 'back'
  | 'menu'
  | 'volume-up'
  | 'volume-down';

/** 全部合法 CEC 语义事件（渲染层收到 IPC 时做白名单校验用） */
export const CEC_KEY_EVENTS: readonly CecKeyEvent[] = [
  'move-up',
  'move-down',
  'move-left',
  'move-right',
  'confirm',
  'back',
  'menu',
  'volume-up',
  'volume-down',
];

/** CEC 状态（设置页展示 + 排障用） */
export interface ICecStatus {
  /** 平台是否支持 CEC（Linux） */
  supported: boolean;
  /** 是否检测到可用 CEC/遥控输入设备 */
  available: boolean;
  /** 当前选中的设备节点（/dev/input/eventX） */
  device: string | null;
  /** 全部候选设备节点 */
  devices: string[];
  /** 采集后端（当前仅 evdev；预留 cec-client/libcec） */
  source: 'evdev' | null;
  /** 采集是否正在运行 */
  running: boolean;
  /** 人类可读说明（不可用原因 / 启用提示） */
  message: string;
}
