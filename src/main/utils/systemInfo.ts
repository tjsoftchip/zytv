import os from 'node:os';
import process from 'node:process';

import { APP_NAME, APP_VERSION } from '@shared/config/appInfo';
import type { IArch, IPlatform, ISystemInfo } from '@shared/types/systemInfo';
import { app } from 'electron';
import macosRelease from 'macos-release';

import { parseCLIArgs } from './argv';

export const platform: IPlatform = (() => {
  const plat = process.platform as NodeJS.Platform | 'ohos' | 'openharmony' | 'harmonyos';
  if (plat === 'win32') return 'win32';
  if (plat === 'darwin') return 'darwin';
  if (plat === 'linux') return 'linux';
  if (plat === 'ohos' || plat === 'openharmony' || plat === 'harmonyos') return 'ohos';
  return 'unknown';
})();

export const release: string = (() => {
  const plat = process.platform as NodeJS.Platform | 'ohos' | 'openharmony' | 'harmonyos';
  if (plat === 'win32') return os.release();
  if (plat === 'darwin') return macosRelease().version;
  if (plat === 'linux') return os.release();
  if (plat === 'ohos' || plat === 'openharmony' || plat === 'harmonyos') return os.release();
  return 'unknown';
})();

export const arch: IArch = (() => {
  const a = process.arch as NodeJS.Architecture;
  if (a === 'x64') return 'x86_64';
  if (a === 'ia32') return 'x86_32';
  if (a === 'arm64') return 'arm_64';
  if (a === 'arm') return 'arm_32';
  if (a === 'mips' || a === 'mipsel') return 'mips';
  if (a === 'loong64') return 'loong_64';
  if (a === 'riscv64') return 'riscv_64';
  return 'unknown';
})();

export const isMacOS: boolean = platform === 'darwin';
export const isWindows: boolean = platform === 'win32';
export const isLinux: boolean = platform === 'linux';
export const isOhOS: boolean = platform === 'ohos';

export const isMacOSTahoe =
  isMacOS &&
  (() => {
    const parts = os.release().split('.');
    // macOS 26 (Tahoe) corresponds to Darwin kernel 25.x
    const darwinMajor = Number.parseInt(parts[0], 10);
    return darwinMajor >= 25;
  })();
export const isWindows11 =
  isWindows &&
  (() => {
    const parts = os.release().split('.');
    const majorVersion = Number.parseInt(parts[0], 10);
    const minorVersion = Number.parseInt(parts[1], 10);
    const buildNumber = Number.parseInt(parts[2], 10);
    // Windows 11 build numbers start from 22000
    return majorVersion === 10 && minorVersion === 0 && buildNumber >= 22_000;
  })();
export const isWindows22H2 =
  isWindows &&
  (() => {
    const parts = os.release().split('.');
    const buildNumber = Number.parseInt(parts[2], 10);
    return buildNumber >= 22621;
  })();

export const isElectron: boolean = !!(process?.versions && process?.versions.electron);

export const isDev: boolean = process.env.NODE_ENV === 'development';
export const isProd: boolean = process.env.NODE_ENV === 'production';

/**
 * Headless 模式：跳过窗口/托盘/菜单创建，只起 Fastify HTTP 服务。
 * 通过环境变量 ZYTV_HEADLESS=true 启用（兼容旧名 ZYFUN_HEADLESS），用于 Server 部署场景。
 */
export const isHeadless: boolean = process.env.ZYTV_HEADLESS === 'true' || process.env.ZYFUN_HEADLESS === 'true';
/**
 * TV 模式：遥控器交互 + 全屏显示。
 * 通过启动参数 --mode=tv 或环境变量 ZYTV_TV_MODE=true 启用（兼容旧名 ZYFUN_TV_MODE）。
 */
export const isTvMode: boolean =
  process.env.ZYTV_TV_MODE === 'true' || process.env.ZYFUN_TV_MODE === 'true' || parseCLIArgs().mode === 'tv';

/**
 * 运行时 TV 模式状态：渲染层切 TV/桌面界面（URL ?mode=tv 整页刷新）时经
 * IPC TV_MODE_CHANGE 通知主进程，使内嵌渲染等行为与"内部实际界面"一致，
 * 不受启动方式（dev/dev:tv/打包后手动切 TV）影响。
 */
let runtimeTvMode = false;

/** 渲染层切换界面模式时调用（true=TV 界面，false=桌面界面） */
export function setRuntimeTvMode(enabled: boolean): void {
  runtimeTvMode = enabled;
}

/** 生效的 TV 模式判定：启动参数（--mode=tv / ZYFUN_TV_MODE）或运行时界面切换 */
export function isTvModeEffective(): boolean {
  return isTvMode || runtimeTvMode;
}
export const isPortable: boolean = isWindows && 'PORTABLE_EXECUTABLE_DIR' in process.env; // only available on Windows
export const isPackaged: boolean = app.isPackaged;

export const delimiter = isWindows ? '\\' : '/';
export const linebreak = isWindows ? '\r\n' : '\n';

/**
 * Get system information
 * @returns {ISystemInfo} Complete system information object
 */
export function getSystemInfo(): ISystemInfo {
  const plat = platform;
  const osRelease = os.release();

  let osString = '';

  switch (plat) {
    case 'win32': {
      // Get Windows version
      const parts = osRelease.split('.');
      const buildNumber = Number.parseInt(parts[2], 10);
      osString = buildNumber >= 22000 ? 'Windows 11' : 'Windows 10';
      break;
    }
    case 'darwin': {
      // macOS version handling using macos-release for better accuracy
      try {
        const macVersionInfo = macosRelease();
        const versionString = macVersionInfo.version.replace(/\./g, '_'); // 15.0.0 -> 15_0_0
        osString = arch === 'arm_64' ? `Mac OS X ${versionString}` : `Intel Mac OS X ${versionString}`; // Mac OS X 15_0_0
      } catch {
        // Fallback to original logic if macos-release fails
        const macVersion = osRelease.split('.').slice(0, 2).join('_');
        osString = arch === 'arm_64' ? `Mac OS X ${macVersion}` : `Intel Mac OS X ${macVersion}`;
      }
      break;
    }
    case 'linux': {
      osString = `Linux ${arch}`;
      break;
    }
    case 'ohos': {
      osString = `OpenHarmony ${arch}`;
      break;
    }
    default: {
      osString = `${platform} ${arch}`;
    }
  }

  return { platform, arch, release, osString };
}

/**
 * Generate User-Agent string based on user system data
 * @returns {string} Dynamically generated User-Agent string
 */
export function generateUserAgent(): string {
  const systemInfo = getSystemInfo();
  const ua = `Mozilla/5.0 (${systemInfo.osString}; ${systemInfo.arch}) AppleWebKit/537.36 (KHTML, like Gecko) ${APP_NAME}/${APP_VERSION} Chrome/124.0.0.0 Safari/537.36`;
  return ua;
}

export default {
  isElectron,
  isWindows,
  isLinux,
  isMacOS,
  isOhOS,
  isDev,
  isProd,
  isHeadless,
  isPackaged,
  isPortable,
  delimiter,
  platform,
  getSystemInfo,
  generateUserAgent,
};
