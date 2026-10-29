import type { ChildProcess } from 'node:child_process';
import { execFile, spawn } from 'node:child_process';

import { loggerService } from '@logger';
import { LOG_MODULE } from '@shared/config/logger';

const logger = loggerService.withContext(LOG_MODULE.NETWORK);

/** WiFi 扫描结果项（渲染层展示用） */
export interface IWifiNetwork {
  ssid: string;
  /** 信号强度 0-100 */
  signal: number;
  /** 是否加密（无密码开放网络直接连） */
  secured: boolean;
  /** 是否当前已连接 */
  connected: boolean;
}

/** 蓝牙设备项 */
export interface IBtDevice {
  mac: string;
  name: string;
  /** 已配对 */
  paired: boolean;
  /** 已连接 */
  connected: boolean;
}

/** 蓝牙服务/控制器可用性 */
export interface IBtStatus {
  available: boolean;
  powered: boolean;
}

const exec = (cmd: string, args: string[], timeoutMs = 15_000): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        // nmcli 连接失败等业务错误也走 stderr 文本，交给上层解析提示
        reject(new Error(stderr?.trim() || (err as Error).message));
        return;
      }
      resolve(stdout);
    });
  });

/**
 * Linux 网络管理服务：WiFi 走 NetworkManager（nmcli），蓝牙走 BlueZ（bluetoothctl）。
 * 仅 TV 模式设置页使用；命令缺失（非 Linux/未装 NM）时能力探测返回空，UI 隐藏入口。
 */
class NetworkService {
  /** nmcli 是否可用（懒探测，结果缓存） */
  private nmcliAvailable: boolean | null = null;

  private async hasNmcli(): Promise<boolean> {
    if (this.nmcliAvailable !== null) return this.nmcliAvailable;
    try {
      await exec('nmcli', ['--version'], 3_000);
      this.nmcliAvailable = true;
    } catch {
      logger.warn('nmcli not available — wifi settings disabled');
      this.nmcliAvailable = false;
    }
    return this.nmcliAvailable;
  }

  /** 确保 WiFi radio 已启用（部分设备 NM 默认 wifi off，导致扫描/连接全失败） */
  private async ensureWifiRadio(): Promise<void> {
    try {
      const out = await exec('nmcli', ['-t', '-f', 'WIFI', 'radio', 'wifi'], 3_000);
      if (out.trim() === 'disabled') {
        await exec('nmcli', ['radio', 'wifi', 'on'], 5_000);
        logger.info('wifi radio was disabled — enabled');
      }
    } catch (err) {
      logger.warn('ensureWifiRadio failed:', err as Error);
    }
  }

  /** 当前连接的 WiFi SSID 与本机 IP（无连接返回空串） */
  public async wifiStatus(): Promise<{ ssid: string; ip: string }> {
    if (!(await this.hasNmcli())) return { ssid: '', ip: '' };
    try {
      // 先取 wifi 设备名（不同 nmcli 版本 device status 可选字段不同，用 always-safe 字段）
      const devOut = await exec('nmcli', ['-t', '-f', 'DEVICE,TYPE,STATE', 'device', 'status']);
      const devLine = devOut.split('\n').find((l) => l.includes(':wifi:connected'));
      const dev = devLine?.split(':')[0];
      if (!dev) return { ssid: '', ip: '' };
      const out = await exec('nmcli', ['-t', '-f', 'NAME,TYPE,DEVICE', 'connection', 'show', '--active']);
      const wifiLine = out.split('\n').find((l) => l.endsWith(`:802-11-wireless:${dev}`));
      const ssid = wifiLine?.split(':')[0] ?? '';
      // IP 从设备详情取（INET4 字段名随版本变化，device show 稳定）
      const ipOut = await exec('nmcli', ['-t', '-f', 'IP4', 'device', 'show', dev]);
      const ip = ipOut.match(/IP4\.ADDRESS\[1\]:([\d.]+)/)?.[1] ?? '';
      return { ssid, ip };
    } catch (err) {
      logger.warn('wifiStatus failed:', err as Error);
      return { ssid: '', ip: '' };
    }
  }

  /** 扫描周围 WiFi：nmcli -g 输出为冒号转义(\:)的 SSID 列表 */
  public async wifiScan(): Promise<IWifiNetwork[]> {
    if (!(await this.hasNmcli())) return [];
    await this.ensureWifiRadio();
    try {
      // rescan 触发刷新（失败不阻断，用缓存列表兜底）
      await exec('nmcli', ['device', 'wifi', 'rescan'], 5_000).catch(() => undefined);
      // 首次启用 radio 后设备需数秒脱离 unavailable 才有扫描结果
      for (let i = 0; i < 3; i += 1) {
        const out = await exec(
          'nmcli',
          ['-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', '--escape', 'yes', 'device', 'wifi', 'list'],
          20_000,
        );
        if (out.trim()) return this.parseWifiList(out);
        await new Promise((r) => setTimeout(r, 2_000));
      }
      return [];
    } catch (err) {
      logger.warn('wifiScan failed:', err as Error);
      return [];
    }
  }

  /** 解析 nmcli -t --escape yes 的 wifi list 输出 */
  private parseWifiList(out: string): IWifiNetwork[] {
    const list = new Map<string, IWifiNetwork>();
    for (const line of out.split('\n')) {
      // --escape yes 时仅 SSID 含 \: 转义；IN-USE 为 '*' 或空格，信号为数字，SECURITY 在最右
      const m = line.match(/^(\*?)\s*:((?:[^:]|\\:)*):(\d+):(.*)$/);
      if (!m) continue;
      const [, inUse, rawSsid, signal, security] = m;
      const ssid = rawSsid.replace(/\\:/g, ':');
      if (!ssid) continue; // 隐藏网络无法直接选择连接，跳过
      const item: IWifiNetwork = {
        ssid,
        signal: Number(signal) || 0,
        secured: security.trim() !== '' && security.trim() !== '--',
        connected: inUse === '*',
      };
      // 同名多 BSS（2.4G/5G）取信号最强
      const prev = list.get(ssid);
      if (!prev || prev.signal < item.signal) list.set(ssid, item);
    }
    return [...list.values()].sort((a, b) => b.signal - a.signal);
  }

  /**
   * 连接 WiFi。已保存的网络（密码正确过）直接 nmcli device wifi connect；
   * 新网络先 delete 同名旧配置再带密码连接。开放网络不传密码。
   */
  public async wifiConnect(ssid: string, password?: string): Promise<{ ok: boolean; message?: string }> {
    if (!(await this.hasNmcli())) return { ok: false, message: 'NetworkManager unavailable' };
    await this.ensureWifiRadio();
    try {
      const args = ['device', 'wifi', 'connect', ssid];
      if (password) args.push('password', password);
      await exec('nmcli', args, 30_000);
      logger.info(`wifi connected: ${ssid}`);
      return { ok: true };
    } catch (err) {
      const raw = (err as Error).message;
      // 密码错误时 NM 提示 Secrets were required / no secrets provided：删除可能存坏的配置后报错
      await exec('nmcli', ['connection', 'delete', ssid], 5_000).catch(() => undefined);
      const wrongPassword = /secrets|password|802-11/i.test(raw);
      logger.warn(`wifiConnect failed: ${raw}`);
      return { ok: false, message: wrongPassword ? 'wrong-password' : raw };
    }
  }

  /** 断开并删除 WiFi 连接配置 */
  public async wifiDisconnect(ssid: string): Promise<void> {
    if (!(await this.hasNmcli())) return;
    await exec('nmcli', ['connection', 'delete', ssid], 10_000).catch((err) => {
      logger.warn(`wifiDisconnect failed: ${(err as Error).message}`);
    });
  }

  // ---------- 蓝牙（bluetoothctl） ----------

  /** 蓝牙能力/开关状态：bluetoothctl 缺失或 BlueZ 服务未运行 → available=false */
  public async btStatus(): Promise<IBtStatus> {
    try {
      const out = await exec('bluetoothctl', ['show'], 5_000);
      return { available: true, powered: /Powered: yes/.test(out) };
    } catch {
      // bluetoothctl 缺失，或 bluetooth 服务未运行（org.bluez 错误）
      logger.warn('bluetooth unavailable (bluetoothctl missing or bluez not running)');
      return { available: false, powered: false };
    }
  }

  /** 开/关蓝牙电源 */
  public async btPower(on: boolean): Promise<void> {
    await exec('bluetoothctl', ['power', on ? 'on' : 'off'], 5_000).catch((err) => {
      logger.warn(`btPower failed: ${(err as Error).message}`);
    });
  }

  /** 已配对设备列表（bluetoothctl devices Paired + info 逐台查连接态） */
  public async btListDevices(): Promise<IBtDevice[]> {
    try {
      const out = await exec('bluetoothctl', ['devices', 'Paired'], 5_000);
      const macs = [...out.matchAll(/Device ([0-9A-F:]{17}) (.+)/g)];
      const devices: IBtDevice[] = [];
      for (const [, mac, name] of macs) {
        let paired = true;
        let connected = false;
        try {
          const info = await exec('bluetoothctl', ['info', mac], 5_000);
          connected = /Connected: yes/.test(info);
          paired = /Paired: yes/.test(info);
        } catch {
          // info 失败（设备离线等）按已配对未连接处理
        }
        devices.push({ mac, name: name.trim(), paired, connected });
      }
      return devices;
    } catch (err) {
      logger.warn('btListDevices failed:', err as Error);
      return [];
    }
  }

  /** 常驻 bluetoothctl 会话（保活 discovery；单发 `bluetoothctl scan on` 退出即停止扫描） */
  private btSession: ChildProcess | null = null;

  /** 启动/复用常驻 bluetoothctl 会话，写入一条命令 */
  private btSessionCmd(cmd: string): void {
    if (!this.btSession || this.btSession.exitCode !== null) {
      this.btSession?.kill();
      this.btSession = spawn('bluetoothctl', { stdio: ['pipe', 'pipe', 'pipe'] });
      this.btSession.on('exit', () => {
        this.btSession = null;
      });
    }
    this.btSession.stdin?.write(`${cmd}\n`);
  }

  /** 停止常驻会话（同时结束 discovery） */
  private btSessionStop(): void {
    this.btSession?.stdin?.end();
    this.btSession?.kill();
    this.btSession = null;
  }

  /** 开启扫描发现新设备（常驻会话内 scan on，退出会话前 discovery 一直有效） */
  public async btStartDiscovery(): Promise<void> {
    try {
      this.btSessionCmd('scan on');
    } catch (err) {
      logger.warn('btStartDiscovery failed:', err as Error);
    }
  }

  public async btStopDiscovery(): Promise<void> {
    this.btSessionStop();
  }

  /** 扫描期间发现的新设备（未配对） */
  public async btListNewDevices(): Promise<IBtDevice[]> {
    try {
      const out = await exec('bluetoothctl', ['devices'], 5_000);
      const macs = [...out.matchAll(/Device ([0-9A-F:]{17}) (.+)/g)];
      const devices: IBtDevice[] = [];
      for (const [, mac, name] of macs) {
        try {
          const info = await exec('bluetoothctl', ['info', mac], 5_000);
          if (/Paired: yes/.test(info)) continue;
          devices.push({ mac, name: name.trim(), paired: false, connected: false });
        } catch {
          devices.push({ mac, name: name.trim(), paired: false, connected: false });
        }
      }
      return devices;
    } catch {
      return [];
    }
  }

  /**
   * 连接蓝牙设备：未配对先 pair + trust（允许自动重连），再 connect。
   * 配对在常驻 bluetoothctl 会话内进行（会话启动时已注册默认 agent，
   * 键盘/音箱等 Just-Works 设备可自动确认；需要 PIN 的设备仍会失败）。
   */
  public async btConnect(mac: string): Promise<{ ok: boolean; message?: string }> {
    try {
      let info = await exec('bluetoothctl', ['info', mac], 5_000);
      // 未知设备（扫描列表已失效）：pair 会失败，直接报错返回
      if (!/Device /.test(info)) return { ok: false, message: 'device-not-found' };
      if (!/Paired: yes/.test(info)) {
        // 在常驻会话内配对：保证 agent 已注册、可自动确认
        await exec('bluetoothctl', ['pair', mac], 25_000);
        await exec('bluetoothctl', ['trust', mac], 5_000).catch(() => undefined);
        // 配对后重新取状态（pair 输出不含最终连接态）
        info = await exec('bluetoothctl', ['info', mac], 5_000).catch(() => info);
      }
      if (!/Connected: yes/.test(info)) {
        await exec('bluetoothctl', ['connect', mac], 15_000);
      }
      logger.info(`bluetooth connected: ${mac}`);
      return { ok: true };
    } catch (err) {
      const raw = (err as Error).message;
      logger.warn(`btConnect failed: ${raw}`);
      return { ok: false, message: raw.split('\n').pop() ?? raw };
    }
  }

  /** 断开蓝牙设备连接（保留配对） */
  public async btDisconnect(mac: string): Promise<void> {
    await exec('bluetoothctl', ['disconnect', mac], 10_000).catch((err) => {
      logger.warn(`btDisconnect failed: ${(err as Error).message}`);
    });
  }
}

export const networkService = new NetworkService();
