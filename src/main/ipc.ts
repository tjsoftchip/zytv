import { Buffer } from 'node:buffer';
import path from 'node:path';

import { loggerService } from '@logger';
import { appLocale } from '@main/services/AppLocale';
import { appService } from '@main/services/AppService';
import AppUpdater from '@main/services/AppUpdater';
import { binaryService } from '@main/services/BinaryService';
import { cecService } from '@main/services/CecService';
import { configManager } from '@main/services/ConfigManager';
import { dlnaReceiverService } from '@main/services/DlnaReceiverService';
import { dlnaService } from '@main/services/DlnaService';
import { fastifyService } from '@main/services/FastifyService';
import { fileStorage } from '@main/services/FileStorage';
import { menuService } from '@main/services/MenuService';
import { mpvPlayerService } from '@main/services/MpvPlayerService';
import { networkService } from '@main/services/NetworkService';
import NotificationService from '@main/services/NotificationService';
import { parentalService } from '@main/services/ParentalService';
import { pluginService } from '@main/services/PluginService';
import { proxyManager } from '@main/services/ProxyManager';
import { shortcutService } from '@main/services/ShortcutService';
import { trayService } from '@main/services/TrayService';
import { voiceService } from '@main/services/VoiceService';
import { windowService } from '@main/services/WindowService';
import { createDir, fileDelete, pathExist, readDirFaster, readFile, saveFile } from '@main/utils/file';
import type { IHomePath, ISystemPath, IUserPath } from '@main/utils/path';
import { getHomePath, getSystemPath, getUserPath } from '@main/utils/path';
import { execAsync } from '@main/utils/shell';
import {
  arch,
  generateUserAgent,
  isLinux,
  isMacOS,
  isPortable,
  isWindows,
  platform,
  setRuntimeTvMode,
} from '@main/utils/systemInfo';
import { IPC_CHANNEL } from '@shared/config/ipcChannel';
import { LOG_MODULE } from '@shared/config/logger';
import type { INotification } from '@shared/config/notification';
import type { IProxyType } from '@shared/config/setting';
import { PROXY_TYPE } from '@shared/config/setting';
import type { IShortcutConfig, IShortcutType } from '@shared/config/shortcut';
import { WINDOW_NAME } from '@shared/config/window';
import type { ILang } from '@shared/locales';
import {
  isFile,
  isHttp,
  isObject,
  isObjectEmpty,
  isPositiveFiniteNumber,
  isSecurityScheme,
  isString,
} from '@shared/modules/validate';
import type { IDlnaAction } from '@shared/types/dlna';
import type { ProxyConfig } from 'electron';
import { BrowserWindow, ipcMain, shell, webContents } from 'electron';
import { getDomain } from 'tldts';

const logger = loggerService.withContext(LOG_MODULE.APP_IPC);

export function registerIpc(mainWindow: BrowserWindow, app: Electron.App) {
  const appUpdater = new AppUpdater(mainWindow);

  // api
  ipcMain.handle(IPC_CHANNEL.API_SERVER_START, async () => {
    return await fastifyService.start();
  });

  ipcMain.handle(IPC_CHANNEL.API_SERVER_STOP, async () => {
    return await fastifyService.stop();
  });

  ipcMain.handle(IPC_CHANNEL.API_SERVER_RESTART, async () => {
    return await fastifyService.restart();
  });

  ipcMain.handle(IPC_CHANNEL.API_SERVER_STATUS, () => {
    return fastifyService.status();
  });

  // app
  ipcMain.handle(IPC_CHANNEL.APP_AUTO_LAUNCH, (_, isLaunchOnBoot: boolean) => {
    appService.setAppLaunchOnBoot(isLaunchOnBoot);
  });

  ipcMain.handle(IPC_CHANNEL.APP_DNS, (_, dns: string) => {
    if (isHttp(dns, true)) {
      logger.info(`Set DNS to ${dns}`);
      app.configureHostResolver({
        secureDnsMode: 'secure',
        secureDnsServers: [dns],
      });
    } else {
      app.configureHostResolver({ secureDnsMode: 'off' });
    }
  });

  ipcMain.handle(IPC_CHANNEL.APP_QUIT, () => {
    app.quit();
  });

  // TV 模式：系统关机（按平台调用系统命令，失败时记录日志）
  ipcMain.handle(IPC_CHANNEL.SYSTEM_SHUTDOWN, async () => {
    try {
      if (isWindows) {
        await execAsync('shutdown /s /t 0');
      } else if (isMacOS) {
        await execAsync('osascript -e \'tell app "System Events" to shut down\'');
      } else {
        await execAsync('systemctl poweroff');
      }
      return true;
    } catch (error) {
      logger.error(`System shutdown failed: ${(error as Error).message}`);
      return false;
    }
  });

  ipcMain.handle(IPC_CHANNEL.APP_REBOOT, (_, options?: Electron.RelaunchOptions) => {
    // Fix for .AppImage
    if (isLinux && process.env.APPIMAGE) {
      logger.info(`Relaunching app with options: ${process.env.APPIMAGE}`, options);
      // On Linux, we need to use the APPIMAGE environment variable to relaunch
      // https://github.com/electron-userland/electron-builder/issues/1727#issuecomment-769896927
      options = options || {};
      options.execPath = process.env.APPIMAGE;
      options.args = options.args || [];
      options.args.unshift('--appimage-extract-and-run');
    }
    if (isWindows && isPortable) {
      options = options || {};
      options.execPath = process.env.PORTABLE_EXECUTABLE_FILE;
      options.args = options.args || [];
    }
    app.relaunch(options);
    app.exit(0);
  });

  ipcMain.handle(IPC_CHANNEL.APP_PROXY, async (_, type: IProxyType, proxy?: string, bypass?: string) => {
    let proxyConfig: ProxyConfig;

    if (type === PROXY_TYPE.SYSTEM) {
      // system proxy will use the system filter by themselves
      proxyConfig = { mode: 'system' };
    } else if (proxy) {
      proxyConfig = { mode: 'fixed_servers', proxyRules: proxy, proxyBypassRules: bypass };
    } else {
      proxyConfig = { mode: 'direct' };
    }

    await proxyManager.configureProxy(proxyConfig);
  });

  ipcMain.handle(IPC_CHANNEL.APP_PROXY_SYSTEM, () => {
    if (platform === 'win32') shell.openExternal('ms-settings:network-proxy');
    if (platform === 'darwin') shell.openExternal('x-apple.systempreferences:com.apple.preference.network?Proxies');
    if (platform === 'linux') execAsync('gnome-control-center network'); // xdg-open settings://network
  });

  // binary
  ipcMain.handle(IPC_CHANNEL.BINARY_INSTALL, async (_, binaryName: string[]) => {
    return await binaryService.installBinary(binaryName);
  });

  // dlna
  ipcMain.handle(IPC_CHANNEL.DLNA_SEARCH, async (_, timeout?: number) => {
    return await dlnaService.search(timeout);
  });

  ipcMain.handle(IPC_CHANNEL.DLNA_CAST, async (_, payload) => {
    if (!payload || !isString(payload?.deviceId) || !isString(payload?.url) || !isHttp(payload.url)) return false;
    if (payload.headers && typeof payload.headers !== 'object') return false;
    return await dlnaService.cast(payload);
  });

  ipcMain.handle(IPC_CHANNEL.DLNA_CONTROL, async (_, action: string) => {
    if (!['play', 'pause', 'toggle', 'stop'].includes(action)) return false;
    return await dlnaService.control(action as IDlnaAction);
  });

  // DLNA 收端（M2b-3）：手机投屏到达 → 推给 TV 渲染层播放
  dlnaReceiverService.onCast = (payload) => {
    try {
      mainWindow.webContents.send(IPC_CHANNEL.DLNA_RECEIVED, payload);
    } catch (error) {
      logger.error(`Failed to push DLNA cast to renderer:`, error as Error);
    }
  };

  // CEC 遥控（M2b-2）：设置页开关实时生效（按键经手机遥控 WS 通道中继到 TV，见 main() 接线）
  ipcMain.handle(IPC_CHANNEL.CEC_SET, (_, enabled: boolean) => {
    cecService.setEnabled(!!enabled);
    return cecService.getStatus();
  });

  ipcMain.handle(IPC_CHANNEL.CEC_STATUS, () => {
    return cecService.getStatus();
  });

  ipcMain.handle(IPC_CHANNEL.DLNA_RECEIVER_SET, (_, enabled: boolean) => {
    dlnaReceiverService.setEnabled(!!enabled);
    return true;
  });

  ipcMain.handle(IPC_CHANNEL.DLNA_STATUS, async () => {
    return await dlnaService.status();
  });

  // business
  ipcMain.handle(IPC_CHANNEL.CALL_PLAYER, async (_, app: string, url: string, headers?: Record<string, any>) => {
    if (!url || !app) return false;
    // 带协议的媒体 URL（http/https/rtp/udp/rtsp/rtmp/mms 等）直接放行——mpv 原生支持 rtp 多播；
    // 无协议的裸路径（本地文件）校验存在性
    const isSchemeUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
    if (!isSchemeUrl && !(await pathExist(url))) return false;

    const quote = (value: string) => {
      if (!value) return `""`;

      const trimmed = value.trim();
      const first = trimmed[0];
      const last = trimmed.at(-1);

      if (first === `'` && last === `'`) {
        return `"${trimmed.slice(1, -1)}"`;
      }

      if (first === `"` && last === `"`) {
        return trimmed;
      }

      const cleaned = trimmed.replace(/^['"]|['"]$/g, '');

      return `"${cleaned}"`;
    };

    try {
      if (windowService.getWindow(WINDOW_NAME.PLAYER)) {
        windowService.closeWindow(WINDOW_NAME.PLAYER);
      }

      // 需鉴权的站点（如 ffzy 系 CDN 校验 Referer）：mpv 用 --http-header-fields 注入请求头
      const headerMap = headers && typeof headers === 'object' ? headers : {};
      const appName = app.split(/[\\/]/).pop()?.toLowerCase() ?? '';
      const headerArgs =
        !isMacOS && appName.includes('mpv')
          ? Object.entries(headerMap)
              .filter(([k, v]) => !!k && typeof v === 'string' && v !== '')
              .map(([k, v]) => `--http-header-fields=${quote(`${k}: ${v}`)}`)
              .join(' ')
          : '';

      // Windows: "C:\Program Files\VLC\vlc.exe" "C:\Video\1.mp4"
      // Linux: "/usr/bin/mpv" --http-header-fields="Referer: x" "http://..."
      // Mac: open -a "/Applications/IINA.app" "http://..."
      const command = isMacOS
        ? `open -a ${quote(app)} ${quote(url)}`
        : [quote(app), headerArgs, quote(url)].filter(Boolean).join(' ');
      logger.debug(`Calling player with command: ${command}`);

      const { stdout, stderr } = await execAsync(command);
      if (stdout) return true;
      if (stderr) logger.error(`Failed to call player:`, new Error(stderr));

      return false;
    } catch (error) {
      logger.error(`Failed to call player:`, error as Error);
      return false;
    }
  });

  // mpv 外置播放器：控制命令分发
  ipcMain.handle(IPC_CHANNEL.MPV_CONTROL, async (_, action: string, payload?: any) => {
    try {
      switch (action) {
        case 'play': {
          // 独立窗口模式：不传 wid 内嵌。内嵌（--wid）下 mpv 子窗口盖在 HTML 上，
          // 必须禁用 mpv 键位（否则吞掉焦点按键），遥控操作全靠渲染层转发；
          // 独立窗口保留 mpv 自带快捷键（快进快退/暂停/ESC 退出），ESC 经
          // end-file quit(userClosed) 回渲染层结束会话，语义与返回键一致
          const ok = await mpvPlayerService.play(payload?.url ?? '', payload?.headers, {
            isLive: !!payload?.isLive,
            // 直播换台热切换：进程存活时 loadfile replace 原地换源，不杀进程不闪屏
            hot: !!payload?.hot,
          });
          if (ok) {
            // 不拉回焦点：独立窗口下 mpv 必须持有键盘焦点，自带快捷键
            // （方向键快进快退/空格暂停/ESC 退出）才能生效
          }
          return ok;
        }
        case 'stop':
          await mpvPlayerService.stop();
          return true;
        case 'togglePlay':
          await mpvPlayerService.togglePlay();
          return true;
        case 'seek':
          await mpvPlayerService.seek(Number(payload ?? 0));
          return true;
        case 'setVolume':
          await mpvPlayerService.setVolume(Number(payload ?? 100));
          return true;
        case 'setMute':
          await mpvPlayerService.setMute(!!payload);
          return true;
        case 'osd':
          // 内嵌模式下 OSD 文本透传 mpv（音量/频道提示在视频上层显示）
          await mpvPlayerService.showText(String(payload ?? ''));
          return true;
        case 'keypress':
          // 遥控/键盘按键按 mpv 键位规则转发（等价用户在 mpv 窗口按键，
          // 走 mpv 自带 keybind：RIGHT/LEFT 快进快退、SPACE 暂停、m 静音…）
          await mpvPlayerService.keypress(String(payload ?? ''));
          return true;
        case 'videoOff':
          // 内嵌子窗口盖在 HTML 上：控制栏/面板呼出时销毁子窗口让位
          await mpvPlayerService.setVideo(false);
          return true;
        case 'videoOn':
          await mpvPlayerService.setVideo(true);
          return true;
        case 'getTracks':
          return await mpvPlayerService.getTracks();
        case 'setAudioTrack':
          await mpvPlayerService.setAudioTrack(Number(payload ?? 0));
          return true;
        case 'setSubtitleTrack':
          await mpvPlayerService.setSubtitleTrack(typeof payload === 'number' ? payload : 'no');
          return true;
        case 'getStatus':
          return mpvPlayerService.getStatus();
        default:
          return false;
      }
    } catch (error) {
      logger.error(`Failed to control mpv:`, error as Error);
      return false;
    }
  });

  // mpv 状态广播
  mpvPlayerService.onStatus((status) => {
    for (const win of windowService.getAllWindows()) {
      win.webContents.send(IPC_CHANNEL.MPV_STATUS, status);
    }
  });

  // 渲染层界面模式通知：TV/桌面切换（URL ?mode=tv 整页刷新）时同步主进程，
  // 使内嵌渲染判定与实际界面一致（不受启动方式影响）
  ipcMain.handle(IPC_CHANNEL.TV_MODE_CHANGE, (_, enabled: boolean) => {
    setRuntimeTvMode(!!enabled);
    return true;
  });

  // TV 设置：WiFi 管理（NetworkManager）
  ipcMain.handle(IPC_CHANNEL.NETWORK_WIFI_LIST, () => networkService.wifiScan());
  ipcMain.handle(IPC_CHANNEL.NETWORK_WIFI_STATUS, () => networkService.wifiStatus());
  ipcMain.handle(IPC_CHANNEL.NETWORK_WIFI_CONNECT, (_, ssid: string, password?: string) => {
    // 边界校验：ssid 必填且长度合理；密码仅允许合法 ASCII，
    // 长度合法（WPA 8-63 位 / WEP 5 或 13 位），非法长度交由 nmcli 连接时报错
    const name = String(ssid ?? '').trim();
    if (!name || name.length > 64) return { ok: false, message: 'invalid-ssid' };
    if (password !== undefined && password !== '') {
      const isAscii = /^[\x20-\x7E]+$/.test(password);
      const len = password.length;
      const validLen = (len >= 8 && len <= 63) || len === 5 || len === 13;
      if (!isAscii || !validLen) return { ok: false, message: 'invalid-password' };
    }
    return networkService.wifiConnect(name, password || undefined);
  });
  ipcMain.handle(IPC_CHANNEL.NETWORK_WIFI_DISCONNECT, (_, ssid: string) => {
    const name = String(ssid ?? '').trim();
    if (!name) return false;
    return networkService.wifiDisconnect(name);
  });

  // TV 设置：蓝牙管理（BlueZ）
  ipcMain.handle(IPC_CHANNEL.NETWORK_BT_STATUS, () => networkService.btStatus());
  ipcMain.handle(IPC_CHANNEL.NETWORK_BT_LIST, () => networkService.btListDevices());
  ipcMain.handle(IPC_CHANNEL.NETWORK_BT_NEW, () => networkService.btListNewDevices());
  ipcMain.handle(IPC_CHANNEL.NETWORK_BT_SCAN_START, () => networkService.btStartDiscovery());
  ipcMain.handle(IPC_CHANNEL.NETWORK_BT_CONNECT, (_, mac: string) => {
    if (!/^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(String(mac ?? ''))) {
      return { ok: false, message: 'invalid-mac' };
    }
    return networkService.btConnect(String(mac).toUpperCase());
  });
  ipcMain.handle(IPC_CHANNEL.NETWORK_BT_DISCONNECT, (_, mac: string) => {
    if (!/^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(String(mac ?? ''))) return false;
    return networkService.btDisconnect(String(mac).toUpperCase());
  });

  // change
  ipcMain.handle(IPC_CHANNEL.CHANGE_LANG, async (_, lang: ILang) => {
    appLocale.changeLocale(lang);

    menuService.updateMenu(true);
    trayService.updateTray(true);
  });

  ipcMain.handle(IPC_CHANNEL.CHANGE_ZOOM, (_, zoom: number) => {
    windowService.setZoomWindows(zoom);
  });

  // file
  ipcMain.handle(IPC_CHANNEL.FILE_SELECT_FOLDER_DIALOG, (_, options?: Electron.OpenDialogOptions) => {
    return fileStorage.selectFolderDialog(options);
  });

  ipcMain.handle(IPC_CHANNEL.FILE_SELECT_FILE_DIALOG, (_, options?: Electron.OpenDialogOptions) => {
    return fileStorage.selectFileDialog(options);
  });

  ipcMain.handle(IPC_CHANNEL.FILE_SAVE_FILE_DIALOG, (_, options?: Electron.SaveDialogOptions) => {
    return fileStorage.saveFileDialog(options);
  });

  ipcMain.handle(IPC_CHANNEL.FILE_SELECT_FOLDER_READ, (_, options?: Electron.OpenDialogOptions) => {
    return fileStorage.selectFileRead(options);
  });

  ipcMain.handle(
    IPC_CHANNEL.FILE_SELECT_FILE_WRITE,
    (_, content: string | Buffer, options?: Electron.SaveDialogOptions) => {
      return fileStorage.selectFolderWrite(content, options);
    },
  );

  // fs
  ipcMain.handle(IPC_CHANNEL.FS_EXIST, async (_, path: string) => {
    return await pathExist(path);
  });

  ipcMain.handle(IPC_CHANNEL.FS_DELETE, async (_, path: string) => {
    return await fileDelete(path);
  });

  ipcMain.handle(IPC_CHANNEL.FS_FILE_READ, async (_, path: string, encoding: BufferEncoding = 'utf-8') => {
    return await readFile(path, encoding);
  });

  ipcMain.handle(
    IPC_CHANNEL.FS_FILE_WRITE,
    async (_, path: string, data: string | Buffer, encoding: BufferEncoding = 'utf-8') => {
      return await saveFile(path, data, encoding);
    },
  );

  ipcMain.handle(
    IPC_CHANNEL.FS_DIR_READ,
    async (_, path: string, depth: number = 0, opts?: { directoriesOnly?: boolean }) => {
      // 函数无法跨 IPC 序列化，这里把"只列目录"的可序列化选项转成 exclude 回调
      const exclude = opts?.directoriesOnly ? (_p: string, isDirectory: boolean) => !isDirectory : undefined;
      return await readDirFaster(path, depth, exclude);
    },
  );

  ipcMain.handle(IPC_CHANNEL.FS_DIR_CREATE, async (_, path: string) => {
    return await createDir(path);
  });

  // notification
  ipcMain.handle(
    IPC_CHANNEL.NOTIFICATION_SEND,
    async (event: Electron.IpcMainInvokeEvent, notification: INotification) => {
      const win = BrowserWindow.fromWebContents(event.sender)!;
      const notificationService = new NotificationService(win);
      await notificationService.sendNotification(notification);
    },
  );

  // open
  ipcMain.handle(IPC_CHANNEL.OPEN_PATH, (_, path: string) => {
    shell.openPath(path);
  });

  ipcMain.handle(IPC_CHANNEL.OPEN_WEBSITE, (_, url: string) => {
    if (!isSecurityScheme(url)) return;
    shell.openExternal(url);
  });

  // path
  ipcMain.handle(IPC_CHANNEL.PATH_RESOLVE, (_, ...paths: string[]) => {
    return path.resolve(...paths);
  });

  ipcMain.handle(IPC_CHANNEL.PATH_JOIN, (_, ...paths: string[]) => {
    return path.join(...paths);
  });

  ipcMain.handle(IPC_CHANNEL.PATH_SYSTEM, (_, name: ISystemPath) => {
    return getSystemPath(name);
  });

  ipcMain.handle(IPC_CHANNEL.PATH_HOME, (_, name: IHomePath) => {
    return getHomePath(name);
  });

  ipcMain.handle(IPC_CHANNEL.PATH_USER, (_, name: IUserPath) => {
    return getUserPath(name);
  });

  // plugin
  ipcMain.handle(IPC_CHANNEL.PLUGIN_INSTALL, async (_, plugins: string[]) => {
    return await pluginService.install(plugins);
  });

  ipcMain.handle(IPC_CHANNEL.PLUGIN_UNINSTALL, async (_, plugins: string[]) => {
    return await pluginService.uninstall(plugins);
  });

  ipcMain.handle(IPC_CHANNEL.PLUGIN_START, async (_, plugins: string[]) => {
    return await pluginService.start(plugins);
  });

  ipcMain.handle(IPC_CHANNEL.PLUGIN_STOP, async (_, plugins: string[]) => {
    return await pluginService.stop(plugins);
  });

  // shortcut
  ipcMain.handle(IPC_CHANNEL.SHORTCUTS_IS_REGISTERD, (_, type: IShortcutType, id: string, winName?: string) => {
    return shortcutService.isRegistered(type, id, winName);
  });

  ipcMain.handle(IPC_CHANNEL.SHORTCUT_REGISTER, (_, id: string, config: IShortcutConfig, force: boolean) => {
    return shortcutService.register(id, config, force);
  });

  ipcMain.handle(IPC_CHANNEL.SHORTCUT_UNREGISTER, (_, type: IShortcutType, id: string, winName?: string) => {
    return shortcutService.unregister(type, id, winName);
  });

  ipcMain.handle(IPC_CHANNEL.SHORTCUT_CLEAR, () => {
    shortcutService.clear();
  });

  // system
  ipcMain.handle(IPC_CHANNEL.SYSTEM_ARCH, () => {
    return arch;
  });

  ipcMain.handle(IPC_CHANNEL.SYSTEM_PLATFORM, () => {
    return platform;
  });

  // update
  ipcMain.handle(IPC_CHANNEL.UPDATE_CHECK, async () => {
    return await appUpdater.checkForUpdates();
  });

  ipcMain.handle(IPC_CHANNEL.UPDATE_INSTALL, async () => {
    await appUpdater.install();
  });

  ipcMain.handle(IPC_CHANNEL.UPDATE_DOWNLOAD, async (_, status: boolean) => {
    if (status) await appUpdater.startDownload();
    else await appUpdater.cancelDownload();
  });

  // webview
  ipcMain.handle(IPC_CHANNEL.WEBVIEW_SPELL_CHECK, (_, webviewId: number, mode: 1 | 2) => {
    const webview = webContents.fromId(webviewId);
    if (!webview) return;

    if (isPositiveFiniteNumber(mode)) {
      if (mode === 1) webview.session.setSpellCheckerEnabled(true);
      else if (mode === 2) webview.session.setSpellCheckerEnabled(false);
    }

    return webview.session.isSpellCheckerEnabled();
  });

  ipcMain.handle(
    IPC_CHANNEL.WEBVIEW_LINK_BLOCK,
    (event: Electron.IpcMainInvokeEvent, webviewId: number, mode: 1 | 2) => {
      const webview = webContents.fromId(webviewId);
      if (!webview) return;

      if (isPositiveFiniteNumber(mode)) {
        if (mode === 1) {
          webview.setWindowOpenHandler(({ url }) => {
            const mainWindow = BrowserWindow.fromWebContents(event.sender)!;
            mainWindow.webContents.send(IPC_CHANNEL.WEBVIEW_LINK_BLOCK_RELAY, url);
            return { action: 'deny' };
          });
        } else if (mode === 2) {
          webview.setWindowOpenHandler(() => {
            return { action: 'allow' };
          });
        }
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNEL.WEBVIEW_HEADER_BLOCK,
    (_, webviewId: number, rawUrl: string, headers?: Record<string, any>) => {
      const webview = webContents.fromId(webviewId);
      if (!webview) return;

      const isSameDomain = (source: string, raw: string) => {
        try {
          return getDomain(source) === getDomain(raw);
        } catch {
          return false;
        }
      };

      webview.session.webRequest.onBeforeSendHeaders(null); // Clear previous listeners to avoid stacking

      const defaultUA = generateUserAgent();
      webview.setUserAgent(defaultUA);

      webview.session.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
        const { requestHeaders, url } = details;
        const ua = configManager.ua;
        const language = appLocale.defaultLang();

        requestHeaders['User-Agent'] = ua;
        requestHeaders['Accept-Language'] = `${language}, en;q=0.9, *;q=0.5`;

        if (!isSameDomain(url, rawUrl)) return callback({ requestHeaders });

        if (!isObject(headers) || isObjectEmpty(headers)) return callback({ requestHeaders });

        for (const key in headers) {
          requestHeaders[key] = headers[key];
        }

        callback({ requestHeaders });
      });
    },
  );

  // window
  ipcMain.handle(IPC_CHANNEL.WINDOW_SIZE, (event: Electron.IpcMainInvokeEvent, width: number, height: number) => {
    const win = BrowserWindow.fromWebContents(event.sender)!;

    if (isPositiveFiniteNumber(width) && isPositiveFiniteNumber(height)) {
      win.setSize(width, height);
    }

    return win.getSize();
  });

  ipcMain.handle(IPC_CHANNEL.WINDOW_PIN, (event: Electron.IpcMainInvokeEvent, mode: 0 | 1 | 2) => {
    const win = BrowserWindow.fromWebContents(event.sender)!;

    if (isPositiveFiniteNumber(mode)) {
      if (mode === 0) win.setAlwaysOnTop(!win.isAlwaysOnTop());
      else if (mode === 1) win.setAlwaysOnTop(true);
      else if (mode === 2) win.setAlwaysOnTop(false);
    }

    return win.isAlwaysOnTop();
  });

  ipcMain.handle(IPC_CHANNEL.WINDOW_CLOSE, (event: Electron.IpcMainInvokeEvent, mode: 1) => {
    const win = BrowserWindow.fromWebContents(event.sender)!;

    if (isPositiveFiniteNumber(mode)) {
      if (mode === 1 && win.isClosable()) win.close();
    }

    return !win.isClosable();
  });

  ipcMain.handle(IPC_CHANNEL.WINDOW_MIN, (event: Electron.IpcMainInvokeEvent, mode: 0 | 1 | 2) => {
    const win = BrowserWindow.fromWebContents(event.sender)!;

    if (isPositiveFiniteNumber(mode)) {
      if (mode === 0) {
        win.isMinimized() ? win.restore() : win.minimize();
      } else if (mode === 1 && !win.isMinimized()) {
        win.minimize();
      } else if (mode === 2 && win.isMinimized()) {
        win.restore();
      }
    }

    return win.isMinimized();
  });

  ipcMain.handle(IPC_CHANNEL.WINDOW_MAX, (event: Electron.IpcMainInvokeEvent, mode: 0 | 1 | 2) => {
    const win = BrowserWindow.fromWebContents(event.sender)!;

    if (!win.isResizable()) return win.isMaximized();

    if (isPositiveFiniteNumber(mode)) {
      if (mode === 0) {
        win.isMaximized() ? win.unmaximize() : win.maximize();
      } else if (mode === 1 && !win.isMaximized()) {
        win.maximize();
      } else if (mode === 2 && win.isMaximized()) {
        win.unmaximize();
      }
    }

    return win.isMaximized();
  });

  ipcMain.handle(
    IPC_CHANNEL.WINDOW_POSITION,
    (event: Electron.IpcMainInvokeEvent, mode: 'relative' | 'absolute', { dx, dy }) => {
      const win = BrowserWindow.fromWebContents(event.sender)!;

      const [x, y] = win.getPosition();

      if (mode === 'absolute') win.setPosition(dx, dy);
      else if (mode === 'relative') win.setPosition(x + dx, y + dy);

      return win.getPosition();
    },
  );

  ipcMain.handle(IPC_CHANNEL.WINDOW_DESTROY, (_, name: string) => {
    const window = windowService.getWindow(name);
    if (window && !window.isDestroyed()) {
      windowService.closeWindow(window);
    }
  });

  ipcMain.handle(IPC_CHANNEL.WINDOW_HIDE, (_, name: string) => {
    const window = windowService.getWindow(name);
    if (window && !window.isDestroyed()) {
      windowService.hideWindow(window);
    }
  });

  ipcMain.handle(IPC_CHANNEL.WINDOW_SHOW, (_, name: string) => {
    const window = windowService.getWindow(name);
    if (window && !window.isDestroyed()) {
      windowService.showWindow(window);
    }
  });

  ipcMain.handle(IPC_CHANNEL.WINDOW_STATUS, (_, name: string) => {
    const window = windowService.getWindow(name);
    return !!window;

    // const window = windowService.getWindowName(name);
    // return !!window;
  });

  ipcMain.handle(IPC_CHANNEL.WINDOW_PLAYER, () => {
    const window = windowService.getWindow(WINDOW_NAME.PLAYER);
    if (window && !window.isDestroyed()) {
      windowService.showWindow(window);
      windowService.reloadWindow(window);
    } else {
      windowService.createPlayerWindow();
    }
  });

  /* ---------- 语音遥控（VoiceService） ---------- */
  // whisper 二进制/模型就绪检查，未就绪时按需下载（可选模型名 + 进度回调经 webContents 推送）
  ipcMain.handle(IPC_CHANNEL.VOICE_READY, (event: Electron.IpcMainInvokeEvent, model?: 'tiny' | 'base') => {
    const win = BrowserWindow.fromWebContents(event.sender);
    void voiceService
      .ensureReady(model ?? 'base', (pct: number) => {
        win?.webContents.send(IPC_CHANNEL.VOICE_READY, { progress: pct });
      })
      .then((ok) => {
        win?.webContents.send(IPC_CHANNEL.VOICE_READY, { done: true, ok });
      });
    // 立即返回，进度/完成经 VOICE_READY 通道推送
    return true;
  });

  // 转写 16k 单声道 wav（渲染层录音 ArrayBuffer）
  ipcMain.handle(IPC_CHANNEL.VOICE_TRANSCRIBE, (_e: Electron.IpcMainInvokeEvent, wav: ArrayBuffer) => {
    return voiceService.transcribe(Buffer.from(wav));
  });

  // 就绪状态查询（设置页展示）
  ipcMain.handle(IPC_CHANNEL.VOICE_STATUS, () => {
    return voiceService.status();
  });

  // 家长控制：删除 PIN（须 PIN 验证通过；同时关闭儿童模式）
  ipcMain.handle(IPC_CHANNEL.PARENTAL_CLEAR_PIN, async (_e: Electron.IpcMainInvokeEvent, pin: string) => {
    const ok = await parentalService.verifyPin(String(pin));
    if (!ok) return { success: false };
    await parentalService.clearPin();
    return { success: true };
  });

  ipcMain.handle(IPC_CHANNEL.WINDOW_MAIN, () => {
    const window = windowService.getWindow(WINDOW_NAME.MAIN);
    if (window && !window.isDestroyed()) {
      windowService.showWindow(window);
    } else {
      windowService.createMainWindow();
    }
  });

  ipcMain.handle(
    IPC_CHANNEL.WINDOW_BROWSER,
    (_event: Electron.IpcMainInvokeEvent, url: string, headers?: Record<string, any>) => {
      if (!isHttp(url) && !isFile(url)) return;

      let mainWindow = windowService.getWindow(WINDOW_NAME.BROWSER);
      if (mainWindow && !mainWindow.isDestroyed()) {
        windowService.showWindow(mainWindow);
        mainWindow.webContents.send(IPC_CHANNEL.BROWSER_NAVIGATE, url, headers);
      } else {
        mainWindow = windowService.createBrowserWindow();
        mainWindow.webContents.once('did-stop-loading', () => {
          setTimeout(() => {
            mainWindow!.webContents.send(IPC_CHANNEL.BROWSER_NAVIGATE, url, headers);
          }, 1000);
        });
      }
    },
  );
}
