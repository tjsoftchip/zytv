import { execFile } from 'node:child_process';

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

  /** 当前连接的 WiFi SSID 与本机 IP（无连接返回空串） */
  public async wifiStatus(): Promise<{ ssid: string; ip: string }> {
    if (!(await this.hasNmcli())) return { ssid: '', ip: '' };
    try {
      const out = await exec('nmcli', ['-t', '-f', 'NAME,TYPE,DEVICE', 'connection', 'show', '--active']);
      const wifiLine = out.split('\n').find((l) => l.includes(':802-11-wireless:'));
      const ssid = wifiLine?.split(':')[0] ?? '';
      const devOut = await exec('nmcli', ['-t', '-f', 'DEVICE,TYPE,STATE,IP4', 'device']);
      const ip = devOut
        .split('\n')
        .find((l) => l.includes(':802-11-wireless:connected'))
        ?.match(/IP4:([\d.]+)/)?.[1];
      return { ssid, ip: ip ?? '' };
    } catch (err) {
      logger.warn('wifiStatus failed:', err as Error);
      return { ssid: '', ip: '' };
    }
  }

  /** 扫描周围 WiFi：nmcli -g 输出为冒号转义(\:)的 SSID 列表 */
  public async wifiScan(): Promise<IWifiNetwork[]> {
    if (!(await this.hasNmcli())) return [];
    try {
      // rescan 触发刷新（失败不阻断，用缓存列表兜底）
      await exec('nmcli', ['device', 'wifi', 'rescan'], 5_000).catch(() => undefined);
      const out = await exec(
        'nmcli',
        ['-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', '--escape', 'yes', 'device', 'wifi', 'list'],
        20_000,
      );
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
    } catch (err) {
      logger.warn('wifiScan failed:', err as Error);
      return [];
    }
  }

  /**
   * 连接 WiFi。已保存的网络（密码正确过）直接 nmcli device wifi connect；
   * 新网络先 delete 同名旧配置再带密码连接。开放网络不传密码。
   */
  public async wifiConnect(ssid: string, password?: string): Promise<{ ok: boolean; message?: string }> {
    if (!(await this.hasNmcli())) return { ok: false, message: 'NetworkManager unavailable' };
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

  /** 开启扫描发现新设备（bluetoothctl 交互命令的单发近似：scan on 后由 devices 列表读取） */
  public async btStartDiscovery(): Promise<void> {
    await exec('bluetoothctl', ['scan', 'on'], 8_000).catch(() => undefined);
  }

  public async btStopDiscovery(): Promise<void> {
    await exec('bluetoothctl', ['scan', 'off'], 5_000).catch(() => undefined);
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
   * 配对可能触发设备端确认（PIN），此处用默认超时等待；失败返回原始错误。
   */
  public async btConnect(mac: string): Promise<{ ok: boolean; message?: string }> {
    try {
      await exec('bluetoothctl', ['info', mac], 5_000);
    } catch {
      // 未知设备（扫描列表已失效）：trust/pair 会失败，直接报错返回
      return { ok: false, message: 'device-not-found' };
    }
    try {
      const info = await exec('bluetoothctl', ['info', mac], 5_000);
      if (!/Paired: yes/.test(info)) {
        await exec('bluetoothctl', ['pair', mac], 20_000);
        await exec('bluetoothctl', ['trust', mac], 5_000).catch(() => undefined);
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
