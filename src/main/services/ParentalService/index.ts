import { dbService } from '@main/services/DbService';
import { hash } from '@zy/crypto';

/** 家长控制 setting 键（tbl_setting，KV） */
export interface IParentalConfig {
  /** 是否启用家长控制（儿童模式） */
  enabled: boolean;
  /** PIN 的 SHA-256 哈希（不存明文；空 = 未设置 PIN） */
  pinHash: string;
  /** PIN 校验失败锁定阈值内的失败计数与窗口 */
  failCount: number;
  failUntil: number;
  /** 每日观看时长上限（分钟，0 = 不限） */
  dailyLimitMinutes: number;
  /** 白名单站点 key 列表（儿童模式仅显示这些站点；空 = 不过滤） */
  allowedSites: string[];
}

const DEFAULT_CONFIG: IParentalConfig = {
  enabled: false,
  pinHash: '',
  failCount: 0,
  failUntil: 0,
  dailyLimitMinutes: 0,
  allowedSites: [],
};

/** 连续失败 N 次后锁定 5 分钟 */
const MAX_FAIL_COUNT = 5;
const LOCK_WINDOW_MS = 5 * 60 * 1000;

const sha256 = (src: string): string => hash.sha256({ src, outputEncode: 'hex' });

/**
 * 家长控制服务：PIN 管理（SHA-256 哈希存储）+ 配置读写（tbl_setting 'parental' 键）。
 * 配置经 tbl_setting 全量云备份跨设备同步是刻意行为：家长控制规则跟随家庭主设备。
 */
class ParentalService {
  private cache: IParentalConfig | null = null;

  async getConfig(force = false): Promise<IParentalConfig> {
    if (this.cache && !force) return this.cache;
    let next: IParentalConfig = { ...DEFAULT_CONFIG };
    try {
      const value = await dbService.setting.getValue('parental');
      next = { ...DEFAULT_CONFIG, ...(typeof value === 'object' && value ? value : {}) };
    } catch {
      next = { ...DEFAULT_CONFIG };
    }
    this.cache = next;
    return next;
  }

  private async save(patch: Partial<IParentalConfig>): Promise<void> {
    const next = { ...(await this.getConfig()), ...patch };
    this.cache = next;
    // 键已存在（启动时 ensureSettingDefaults 会补齐默认行）走 update；
    // update 影响行数为 0（行缺失）时回退 insert，避免主键冲突 500
    const updated = await dbService.setting.update({ key: 'parental', value: next });
    if (!Array.isArray(updated) || updated.length === 0) {
      await dbService.setting.add({ key: 'parental', value: next });
    }
  }

  /** 是否已设置 PIN */
  async hasPin(): Promise<boolean> {
    return !!(await this.getConfig()).pinHash;
  }

  /** 设置/修改 PIN（首次无需旧 PIN；已设置时须先 verifyPin 成功） */
  async setPin(pin: string): Promise<boolean> {
    if (!/^\d{4,8}$/.test(pin)) return false;
    await this.save({ pinHash: sha256(pin), failCount: 0, failUntil: 0 });
    return true;
  }

  /** 删除 PIN（须先 verifyPin 成功；同时关闭儿童模式——无 PIN 的儿童模式无法退出） */
  async clearPin(): Promise<void> {
    await this.save({ pinHash: '', failCount: 0, failUntil: 0, enabled: false });
  }

  /** PIN 校验：连续失败 MAX_FAIL_COUNT 次锁定 LOCK_WINDOW */
  async verifyPin(pin: string): Promise<boolean> {
    const config = await this.getConfig();
    const now = Date.now();
    if (config.failUntil > now) return false;

    if (config.pinHash && sha256(pin) === config.pinHash) {
      await this.save({ failCount: 0, failUntil: 0 });
      return true;
    }
    const failCount = (config.failCount ?? 0) + 1;
    await this.save({
      failCount,
      failUntil: failCount >= MAX_FAIL_COUNT ? now + LOCK_WINDOW_MS : 0,
    });
    return false;
  }

  /** 家长控制总开关（启用需已设 PIN） */
  async setEnabled(enabled: boolean): Promise<boolean> {
    if (enabled && !(await this.hasPin())) return false;
    await this.save({ enabled });
    return true;
  }

  /** 每日观看时长上限（分钟，0 = 不限） */
  async setDailyLimit(minutes: number): Promise<void> {
    await this.save({ dailyLimitMinutes: Math.max(0, Math.round(minutes)) });
  }

  /** 白名单站点（儿童模式仅显示；空 = 不过滤） */
  async setAllowedSites(siteKeys: string[]): Promise<void> {
    await this.save({ allowedSites: Array.isArray(siteKeys) ? siteKeys : [] });
  }

  /** 今日已观看分钟数（tbl_history 当日 watchTime 求和，含所有设备当日记录） */
  async todayWatchedMinutes(): Promise<number> {
    try {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const rows = await dbService.history.getByField({});
      const list = Array.isArray(rows) ? rows : [];
      const totalSeconds = list
        .filter((r) => (r.updatedAt ?? 0) >= startOfDay.getTime())
        .reduce((sum, r) => sum + (r.watchTime ?? 0), 0);
      return Math.round(totalSeconds / 60);
    } catch {
      return 0;
    }
  }
}

export const parentalService = new ParentalService();
