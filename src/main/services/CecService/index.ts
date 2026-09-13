/**
 * CecService —— CEC/红外遥控采集服务（M2b-2 主进程侧）。
 *
 * 目标场景：Linux TV 主机（迷你主机/电视盒子直连电视），电视遥控器（CEC）或
 * 红外遥控器按键 → 驱动本应用 TV 模式。路径：
 *
 *   电视遥控（CEC）/ 红外遥控
 *     → 内核输入子系统（cec 驱动 / rc-core + ir-keytable / 通用 IR 接收器）
 *     → /dev/input/eventX（evdev，标准 EV_KEY 事件）
 *     → 本服务读取并解析为统一语义按键（src/main/services/CecService/keymap.ts）
 *     → IPC `cec:key` 推给渲染层 → TV keymap dispatchTvKey
 *
 * 说明：
 * - 复用 Linux 输入子系统天然把 CEC/IR 归一为 input event（对应计划文档 M2b-2 的
 *   "统一 InputEvent → keymap" 路线），无需 libcec 原生绑定（避免新增 native 依赖）；
 * - libcec 守护（USB-CEC 适配器）与 CEC 开关机联动记 backlog（见 docs/media-host-dev-plan.md）；
 * - 红外键自学习（ir-keytable 键码表）v1 先做"内置键码表 + 设备自动发现"，
 *   自学习界面后续迭代。
 */

import { Buffer } from 'node:buffer';
import { closeSync, constants as fsConstants, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';

import { loggerService } from '@logger';
import { isLinux } from '@main/utils/systemInfo';
import { LOG_MODULE } from '@shared/config/logger';
import type { CecKeyEvent, ICecStatus } from '@shared/types/cec';

import { isRemoteDeviceName, mapEvdevKey, parseEvdevEvents } from './keymap';

const logger = loggerService.withContext(LOG_MODULE.APP_SERVICE);

/** O_RDONLY | O_NONBLOCK：evdev 设备以非阻塞只读打开（无数据时 read 抛 EAGAIN） */
const O_RDONLY_NONBLOCK = fsConstants.O_RDONLY | fsConstants.O_NONBLOCK;

/** 设备发现/轮询间隔（ms） */
const POLL_MS = 30;
/** 设备热插拔重新扫描间隔（ms） */
const RESCAN_MS = 5000;

export interface ICecDevice {
  /** /dev/input/eventX */
  path: string;
  /** sysfs 设备名（/sys/class/input/eventX/device/name） */
  name: string;
  /** 已打开的文件描述符 */
  fd?: number;
  /** 未消费完的事件字节缓冲（跨 poll 拼接部分帧） */
  pending?: Buffer;
}

/**
 * 扫描 /dev/input/eventX，读取 sysfs 设备名过滤出候选遥控设备。
 * 权限不足或目录缺失时返回空数组（由 getStatus 给出原因）。
 */
export function discoverDevices(): ICecDevice[] {
  const inputDir = '/dev/input';
  let names: string[];
  try {
    names = readdirSync(inputDir).filter((n) => n.startsWith('event'));
  } catch {
    return [];
  }

  const devices: ICecDevice[] = [];
  for (const node of names) {
    const path = join(inputDir, node);
    let name = '';
    try {
      // /sys/class/input/eventX/device/name → 输入设备名
      name = readFileSync(join('/sys/class/input', node, 'device/name'), 'utf8').trim();
    } catch {
      // 部分内核路径 /sys/class/input/eventX/name；取不到名则跳过（无权限场景）
      try {
        name = readFileSync(join('/sys/class/input', node, 'name'), 'utf8').trim();
      } catch {
        continue;
      }
    }
    if (!isRemoteDeviceName(name)) continue;
    devices.push({ path, name });
  }
  return devices;
}

/**
 * CEC 遥控服务：自动发现遥控输入设备并轮询读取 EV_KEY 事件。
 * 仅 Linux 有效；其他平台 getStatus().supported = false。
 */
class CecService {
  private static instance: CecService | null = null;

  /** 当前采集中的设备（fd 打开） */
  private devices: ICecDevice[] = [];
  /** 轮询定时器 */
  private pollTimer: NodeJS.Timeout | null = null;
  /** 热插拔重扫定时器 */
  private rescanTimer: NodeJS.Timeout | null = null;
  private enabled = false;
  private lastStatus: ICecStatus = this.buildStatus();

  /** 按键回调（由 main/ipc.ts 接线推给渲染层） */
  public onKey: ((key: CecKeyEvent) => void) | null = null;

  public static getInstance(): CecService {
    if (!CecService.instance) CecService.instance = new CecService();
    return CecService.instance;
  }

  public getStatus(): ICecStatus {
    return this.lastStatus;
  }

  /** 实时开关（设置页调用）：开启启动轮询，关闭释放 fd */
  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) {
      this.start();
    } else {
      this.stop();
    }
  }

  /** 应用退出清理 */
  public close(): void {
    this.stop();
  }

  /** 设备是否在运行（供 Fastify/状态查询） */
  public isRunning(): boolean {
    return this.enabled && this.pollTimer !== null;
  }

  private start(): void {
    if (this.pollTimer) return;
    logger.info('CEC remote service starting');
    this.rescanDevices();
    this.pollTimer = setInterval(() => this.pollEvents(), POLL_MS);
    this.pollTimer.unref?.();
    this.rescanTimer = setInterval(() => this.rescanDevices(), RESCAN_MS);
    this.rescanTimer.unref?.();
    this.lastStatus = this.buildStatus();
  }

  private stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.rescanTimer) {
      clearInterval(this.rescanTimer);
      this.rescanTimer = null;
    }
    for (const dev of this.devices) {
      if (dev.fd !== undefined) {
        try {
          closeSync(dev.fd);
        } catch {
          // 忽略关闭异常
        }
        dev.fd = undefined;
      }
    }
    this.devices = [];
    this.lastStatus = this.buildStatus();
    logger.info('CEC remote service stopped');
  }

  /** 重新发现设备：打开新出现设备、关闭消失设备（热插拔） */
  private rescanDevices(): void {
    if (!isLinux || !this.enabled) return;

    const discovered = discoverDevices();
    const nextPaths = new Set(discovered.map((d) => d.path));
    const currentPaths = new Set(this.devices.map((d) => d.path));

    // 关闭已消失设备
    for (const dev of this.devices) {
      if (!nextPaths.has(dev.path) && dev.fd !== undefined) {
        try {
          closeSync(dev.fd);
        } catch {
          // 忽略
        }
        dev.fd = undefined;
        logger.info(`CEC device removed: ${dev.path} (${dev.name})`);
      }
    }
    this.devices = this.devices.filter((d) => nextPaths.has(d.path) || d.fd === undefined);

    // 打开新出现设备
    for (const dev of discovered) {
      if (currentPaths.has(dev.path)) continue;
      try {
        // O_NONBLOCK：无数据时 read 返回 EAGAIN，不阻塞事件循环
        const fd = openSync(dev.path, O_RDONLY_NONBLOCK);
        this.devices.push({ ...dev, fd });
        logger.info(`CEC device opened: ${dev.path} (${dev.name})`);
      } catch (error) {
        // 无权限/设备忙：跳过并记录（状态里给出原因）
        logger.warn(`CEC device open failed: ${dev.path}: ${(error as Error).message}`);
      }
    }

    this.lastStatus = this.buildStatus();
  }

  /** 轮询所有打开设备的事件 */
  private pollEvents(): void {
    if (!this.enabled) return;
    for (const dev of this.devices) {
      if (dev.fd === undefined) continue;
      this.readDeviceEvents(dev);
    }
  }

  /** 读取单个设备积累的按键事件（尽力读，EAGAIN 即停止；用 parseEvdevEvents 拼接部分帧） */
  private readDeviceEvents(dev: ICecDevice): void {
    const fd = dev.fd!;
    const chunk = Buffer.alloc(24 * 16);
    let acc = dev.pending ?? Buffer.alloc(0);
    for (let i = 0; i < 16; i++) {
      let bytesRead = 0;
      try {
        bytesRead = readSync(fd, chunk, 0, chunk.length, null);
      } catch {
        break; // EAGAIN：无更多数据
      }
      if (bytesRead <= 0) break;
      acc = Buffer.concat([acc, chunk.subarray(0, bytesRead)]);
    }
    if (acc.length === 0) return;

    const { events, consumed } = parseEvdevEvents(acc);
    dev.pending = acc.subarray(consumed);
    for (const ev of events) {
      const key = mapEvdevKey(ev.code, ev.value);
      if (key) this.onKey?.(key);
    }
  }

  /** 组装对外状态（含不可用原因，供设置页展示） */
  private buildStatus(): ICecStatus {
    const supported = isLinux;
    const devices = this.devices.length > 0 ? this.devices.map((d) => d.path) : [];
    const device = this.devices[0]?.path ?? null;
    const available = supported && devices.length > 0;
    let message = '';
    if (!supported) {
      message = 'CEC/IR remote control is only supported on Linux';
    } else if (!available) {
      message =
        'No CEC/IR remote input device detected. Connect a TV via HDMI-CEC (or an IR receiver), ' +
        'and ensure the current user can read /dev/input (input group).';
    } else {
      message = this.enabled ? 'CEC/IR remote collecting' : 'CEC/IR remote device ready';
    }
    return {
      supported,
      available,
      device,
      devices,
      source: 'evdev',
      running: this.enabled && this.pollTimer !== null,
      message,
    };
  }
}

export const cecService = CecService.getInstance();
