import { APP_DATABASE_PATH } from '@main/utils/path';
import { generateUserAgent } from '@main/utils/systemInfo';
import { PROXY_TYPE } from '@shared/config/setting';
import type { ITheme } from '@shared/config/theme';
import { THEME } from '@shared/config/theme';
import type { ILang } from '@shared/locales';
import { isHttp, isPositiveFiniteNumber, isValidUa } from '@shared/modules/validate';
import type { ProxyConfig } from 'electron';
import Store from 'electron-store';

export enum IStore {
  THEME = 'theme',
  ZOOM = 'zoom',
  LANG = 'lang',
  DNS = 'dns',
  HARDWARE_ACCELERATION = 'hardwareAcceleration',
  /** DLNA 收端（投屏接收）开关 */
  DLNA_RECEIVER = 'dlnaReceiver',
  /** CEC/红外遥控开关（TV 模式遥控器控制） */
  CEC = 'cec',
  TIMEOUT = 'timeout',
  UA = 'ua',
  DEBUG = 'debug',
  PROXY = 'proxy',
  /** 用户自定义 KTV 产物/歌词保存目录（空 = 默认 userData/ktv/songs） */
  KTV_SONGS_DIR = 'ktvSongsDir',
}

export type IStoreKey = `${IStore}`;

export const STORE_KEYS: IStoreKey[] = Object.values(IStore);

export class ConfigManager {
  private store: Store;

  constructor() {
    this.store = new Store({
      name: 'config',
      cwd: APP_DATABASE_PATH,
    });
  }

  public get theme(): ITheme {
    const val = this.get(IStore.THEME, 'system');
    return ([THEME.LIGHT, THEME.DARK, THEME.SYSTEM] as ITheme[]).includes(val) ? val : 'system';
  }

  public get lang(): ILang {
    return this.get(IStore.LANG, 'system');
  }

  public get zoom(): number {
    const val = this.get(IStore.ZOOM, 1);
    return isPositiveFiniteNumber(val) ? val : 1;
  }

  public get dns(): string {
    const val = this.get(IStore.DNS, '');
    return isHttp(val, true) ? val : '';
  }

  public get hardwareAcceleration(): boolean {
    return !!this.get(IStore.HARDWARE_ACCELERATION, true);
  }

  public get dlnaReceiver(): boolean {
    return !!this.get(IStore.DLNA_RECEIVER, false);
  }

  /** CEC/红外遥控（Linux + /dev/input 输入设备；TV 模式电视遥控器控制） */
  public get cec(): boolean {
    return !!this.get(IStore.CEC, false);
  }

  public get timeout(): number {
    const val = this.get(IStore.TIMEOUT, 10 * 1000);
    return isPositiveFiniteNumber(val) ? val : 10 * 1000;
  }

  public get ua(): string {
    const val = this.get(IStore.UA, generateUserAgent());
    return isValidUa(val) ? val : generateUserAgent();
  }

  public get debug(): boolean {
    return !!this.get(IStore.DEBUG, false);
  }

  public get proxy(): ProxyConfig {
    const { type, url: proxy, bypass } = this.get(IStore.PROXY, { type: 'system', url: '', bypass: '' });
    let proxyConfig: ProxyConfig;

    if (type === PROXY_TYPE.SYSTEM) {
      proxyConfig = { mode: 'system' };
    } else if (proxy) {
      proxyConfig = { mode: 'fixed_servers', proxyRules: proxy, proxyBypassRules: bypass };
    } else {
      proxyConfig = { mode: 'direct' };
    }

    return proxyConfig;
  }

  public set(key: string, value: unknown) {
    this.store.set(key, value);
  }

  public get<T>(key: string, defaultValue?: T) {
    return this.store.get(key, defaultValue) as T;
  }
}

export const configManager = new ConfigManager();
