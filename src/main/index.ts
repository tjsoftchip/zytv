// don't reorder this file, it's used to initialize the app data dir and
// other which should be run before the main process is ready

import { cpSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';

import { electronApp, optimizer } from '@electron-toolkit/utils';
import { loggerService } from '@logger';
import { registerIpc } from '@main/ipc';
import { appLocale } from '@main/services/AppLocale';
import { cecService } from '@main/services/CecService';
import { configManager } from '@main/services/ConfigManager';
import { dbService } from '@main/services/DbService';
import { fastifyService } from '@main/services/FastifyService';
import {
  setup as filmCmsSetup,
  terminate as filmCmsTerminate,
} from '@main/services/FastifyService/routes/v1/film/cms/utils/cache';
import { fileStorage } from '@main/services/FileStorage';
import { analysisQueue } from '@main/services/KtvService/AnalysisQueue';
import { menuService } from '@main/services/MenuService';
import { pluginService } from '@main/services/PluginService';
import { handleProtocolUrl, setupAppImageDeepLink } from '@main/services/ProtocolClient';
import { proxyManager } from '@main/services/ProxyManager';
import { remoteControlService } from '@main/services/RemoteControlService';
import { subscribeService } from '@main/services/SubscribeService';
import { trayService } from '@main/services/TrayService';
import { windowService } from '@main/services/WindowService';
import { isDev, isHeadless, isLinux, isMacOS, isWindows } from '@main/utils/systemInfo';
import { APP_NAME, APP_NAME_PROTOCOL } from '@shared/config/appInfo';
import { IPC_CHANNEL } from '@shared/config/ipcChannel';
import { LOG_MODULE } from '@shared/config/logger';
import { CacheService } from '@shared/modules/cache';
import { runFunction } from '@shared/modules/function';
import { isBoolean, isHttp } from '@shared/modules/validate';
import type { IAuthCacheProgress, IAuthCert, IAuthRelayPayload } from '@shared/types/auth';
import { app, BrowserWindow, crashReporter, ipcMain } from 'electron';
import installExtension, { VUEJS_DEVTOOLS } from 'electron-devtools-installer';
import fixPath from 'fix-path';

const logger = loggerService.withContext(LOG_MODULE.MAIN);

/**
 * userData 目录迁移（更名 zyfun → zytv 一次性兼容）：
 * 旧版数据在 `<用户目录>/zyfun`（Electron 默认按 package.json name 取 userData），
 * 新版为 `<用户目录>/zytv`。首次启动时若新目录不存在且旧目录存在则整体迁移，
 * 避免用户升级后丢失数据库/配置/插件。
 */
const migrateLegacyUserData = (): void => {
  try {
    const newPath = app.getPath('userData');
    if (app.getPath('userData').endsWith('zytv') && !existsSync(newPath)) {
      const legacyPath = join(dirname(newPath), 'zyfun');
      if (existsSync(legacyPath)) {
        cpSync(legacyPath, newPath, { recursive: true });
        logger.info(`已从旧数据目录迁移: ${legacyPath} -> ${newPath}`);
      }
    }
  } catch (err) {
    logger.warn(`旧数据目录迁移失败，将使用全新目录: ${String(err)}`);
  }
};

migrateLegacyUserData();

/** Linux /dev/dri render 节点探测：存在才注入 VAAPI 硬解 feature（缺失自动降级软解） */
const detectDriAvailable = (): boolean => {
  try {
    if (!existsSync('/dev/dri')) return false;
    return readdirSync('/dev/dri').some((name) => name.startsWith('renderD'));
  } catch {
    return false;
  }
};

// enable local crash reports
crashReporter.start({
  productName: APP_NAME,
  submitURL: '',
  uploadToServer: false,
});

/**
 * Environment Variable Repair
 */
const setupEnv = () => {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // ignore TLS certificate errors
  process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true'; // disable security warnings

  // Headless 模式：禁用 Chromium SUID sandbox。
  // Ubuntu 上 chrome-sandbox 需 root:root + 4755 权限，否则启动即 FATAL 退出；
  // server 部署通常无法保证该权限（且无窗口 UI，sandbox 防护价值有限）。
  if (isHeadless) {
    app.commandLine.appendSwitch('no-sandbox');
  }

  // 注意：ozone-platform / disable-gpu 等 Chromium 开关必须在 electron 进程启动时
  // 以命令行参数传入（见 package.json dev:tv 的 `-- --ozone-platform=x11 --disable-gpu`），
  // 这里 appendSwitch 已无效——ozone 平台在主进程 JS 执行前就初始化定型。

  process.on('warning', (warning) => {
    logger.warn(`Capture Warning: ${warning.message}`);
  });

  // handle uncaught exception and unhandled rejection globally（含 dev：vm 沙箱
  // 内第三方插件脚本的 fire-and-forget rejection 也会冒泡到进程，统一记日志降噪）
  process.on('uncaughtException', (error) => {
    logger.error('Uncaught Exception:', error);
  });

  process.on('unhandledRejection', (reason, promise) => {
    // 已知噪音降级：MusicFree/lx 插件内部 fire-and-forget 请求失败（503/403/TLS 断连等）会逃逸到主进程，
    // 这类网络类错误仅记录 message，避免整对象/堆栈刷屏；其余仍按 error 记录保留可观测性。
    const message = (reason as Error)?.message ?? String(reason);
    const isNetworkNoise =
      reason instanceof Error &&
      /AxiosError|ECONNRESET|socket disconnected|TLS|timeout/i.test(`${reason.name} ${message}`);
    if (isNetworkNoise) {
      logger.warn(`[noise] Unhandled Rejection: ${message}`);
      return;
    }
    logger.error(`Unhandled Rejection at: ${promise} reason: ${reason}`);
  });

  fixPath(); // fix environment
};

/**
 * Application Initialization Processing
 */
const setupApp = async () => {
  /**
   * Disable hardware acceleration if setting is enabled
   */
  const dbHardwareAcceleration = configManager.hardwareAcceleration;
  const disableHardwareAcceleration = isBoolean(dbHardwareAcceleration) ? !dbHardwareAcceleration : false;
  if (disableHardwareAcceleration) {
    app.disableHardwareAcceleration();
  }

  /**
   * Disable chromium's window animations
   * main purpose for this is to avoid the transparent window flashing when it is shown
   * (especially on Windows for SelectionAssistant Toolbar)
   * Know Issue: https://github.com/electron/electron/issues/12130#issuecomment-627198990
   */
  if (isWindows) {
    app.commandLine.appendSwitch('wm-window-animations-disabled');
  }

  /**
   * Enable GlobalShortcutsPortal for Linux Wayland Protocol
   * see: https://www.electronjs.org/docs/latest/api/global-shortcut
   */
  if (isLinux && process.env.XDG_SESSION_TYPE === 'wayland') {
    app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');
  }

  /**
   * Set window class and name for Linux
   * This ensures the window manager identifies the app correctly on both X11 and Wayland
   */
  if (isLinux) {
    app.commandLine.appendSwitch('class', APP_NAME);
    app.commandLine.appendSwitch('name', APP_NAME);
  }

  /**
   * Enable Chromium features
   * https://github.com/microsoft/vscode/pull/241640/files
   */
  const enableFeatures = [
    'DocumentPolicyIncludeJSCallStacksInCrashReports', // unresponsive renderer js call stacks
    'EarlyEstablishGpuChannel', // early establish gpu channel
    'EstablishGpuChannelAsync', // early establish gpu channel
    'PlatformHEVCDecoderSupport', // HEVC video decoding support
    'CanvasOopRasterization', // Canvas OOP rasterization
  ];

  /**
   * Linux 硬解（VAAPI）：仅在硬件加速开启且 /dev/dri render 节点存在时注入。
   * /dev/dri 缺失（容器/虚拟显卡/无 GPU 主机）自动降级软解——避免
   * VaapiIgnoreDriverChecks 在无驱动环境下引发花屏/崩溃（M2a-1，软解兜底）。
   *
   * 已验证（RK3399 板上实验 2026-09-18）：这些 VAAPI feature 开关只对编译期
   * 启用了 use_vaapi/libva 的 Chromium 构建有效；Electron 官方二进制（zytv 用的
   * Chrome/146 构建）不链接 libva、也不含 vaapi_wrapper/v4l2 解码代码，开关无效
   * 并回退软解。Linux 端视频硬解走下方 MpvPlayerService 的 vaapi-copy 路径。
   */
  if (isLinux && !disableHardwareAcceleration && detectDriAvailable()) {
    // ARM SBC (RK3399/Mali panfrost 等): Chromium 默认 EGL 路径在 panfrost 上
    // 报 "GLES3 is unsupported and ES version fallback is disabled" 导致 GPU 进程
    // 退出、退回纯软件渲染。改走 ANGLE gl-egl 路径可正常初始化 GPU 进程；
    // x86 桌面 (Intel/AMD) 本身不受影响，ANGLE gl-egl 在其上同样可用。
    app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', 'gl-egl');
    app.commandLine.appendSwitch('ignore-gpu-blocklist'); // panfrost 等在 Chromium GPU 黑名单中, 需绕过
    enableFeatures.push(
      'VaapiVideoDecoder', // VA-API video decoder (Intel/AMD/v4l2request)
      'VaapiVideoDecodeLinuxGL', // Linux 桌面 VAAPI 解码路径 (Chromium 146)
      'UseMultiPlaneFormatForHardwareVideo', // Fix frame pool issue
      'VaapiIgnoreDriverChecks', // Ignore driver compatibility check
    );
  }
  app.commandLine.appendSwitch('enable-features', enableFeatures.join(','));
  app.commandLine.appendSwitch('ignore-certificate-errors'); // ignore certificate errors
  app.commandLine.appendSwitch('disable-web-security'); // disable web security
  app.commandLine.appendSwitch('disable-http-cache'); // disable HTTP cache

  /**
   * Disable Chromium features
   */
  const disableFeatures = [
    'OutOfBlinkCors', // Disable CORS for cross-origin requests
    'SameSiteByDefaultCookies', // Enable SameSite cookies by default
    'CookiesWithoutSameSiteMustBeSecure', // Allow cookies without SameSite to be secure
    'BlockInsecurePrivateNetworkRequests', // Block insecure requests initiated by private networks
  ];
  // Linux 硬解时禁用 ChromeOS 直连解码路径，让视频走标准 VAAPI
  if (isLinux && !disableHardwareAcceleration && detectDriAvailable()) {
    disableFeatures.push('UseChromeOSDirectVideoDecoder');
  }
  app.commandLine.appendSwitch('disable-features', disableFeatures.join(','));
};

/**
 * Application Ready Processing
 */
const setupReady = () => {
  app.whenReady().then(async () => {
    // Set app user model id for windows
    electronApp.setAppUserModelId(import.meta.env.VITE_MAIN_BUNDLE_ID);

    // Set doh
    const hostResolver = configManager.dns;
    if (isHttp(hostResolver, true)) {
      logger.info(`Using secure dns: ${hostResolver}`);
      app.configureHostResolver({
        secureDnsMode: 'secure',
        secureDnsServers: [hostResolver],
      });
    }

    // Headless 模式：跳过窗口/托盘/菜单，只保留 HTTP 服务
    if (isHeadless) {
      logger.info('Running in headless mode, skipping window/tray/menu creation');
      return;
    }

    const mainWindow = windowService.createMainWindow();

    trayService.updateTray(true);
    menuService.updateMenu(true);

    registerIpc(mainWindow, app);

    // Setup deep link for AppImage on Linux
    await setupAppImageDeepLink();

    if (isDev) {
      installExtension([VUEJS_DEVTOOLS])
        .then(([...args]) => logger.info(`Added devtool extensions: ${args.map((arg) => arg.name).join(', ')}`))
        .catch((error) => logger.error('An error occurred: ', error));
    }
  });

  app.on(
    'login',
    (
      event: Electron.Event,
      webContents: Electron.WebContents,
      request: Electron.AuthenticationResponseDetails,
      authInfo: Electron.AuthInfo,
      callback,
    ) => {
      if (authInfo.isProxy || authInfo.scheme !== 'basic') return;
      event.preventDefault();

      const url = request.url;
      const key = `${authInfo.scheme}:${authInfo.host}:${authInfo.port}:${authInfo.realm}`;
      const progressKey = `login-progress:${key}`;
      const authKey = `login-auth:${key}`;
      const attemptKey = `login-attempt:${key}`;

      logger.info(`Received login request for ${url}`);

      // If caching has been tried before, it means that caching is wrong
      if (CacheService.has(attemptKey)) {
        CacheService.remove(authKey);
        CacheService.remove(attemptKey);
      }

      // Try cache
      if (CacheService.has(authKey)) {
        const { username, password } = CacheService.get<IAuthCert>(authKey)!;
        CacheService.set(attemptKey, true); // Mark cache attempt
        callback(username, password);
        return;
      }

      CacheService.set(progressKey, { callback, webContentsId: webContents.id, url }); // Store current auth context

      const mainWindow = BrowserWindow.fromWebContents(webContents)!;
      mainWindow.webContents.send(IPC_CHANNEL.LOGIN_BASIC, { authInfo, webContentsId: webContents.id, url });
      // webContents.send(IPC_CHANNEL.LOGIN_BASIC, { authInfo, webContentsId: webContents.id, url });

      ipcMain.once(IPC_CHANNEL.LOGIN_BASIC_RELAY, (_, payload: IAuthRelayPayload) => {
        const { authInfo, authCert, webContentsId } = payload;
        const { username, password } = authCert;

        const key = `${authInfo.scheme}:${authInfo.host}:${authInfo.port}:${authInfo.realm}`;
        const progressKey = `login-progress:${key}`;
        const progress = CacheService.get<IAuthCacheProgress>(progressKey);

        if (!progress || progress.webContentsId !== webContentsId) return;

        progress.callback(username, password); // Callback auth
        CacheService.set(`login-auth:${key}`, { username, password }); // Set auth cache

        CacheService.remove(progressKey); // Clean progress cache
      });
    },
  );

  app.on('web-contents-created', (_, webContents) => {
    webContents.session.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Document-Policy': ['include-js-call-stacks-in-crash-reports'],
        },
      });
    });

    webContents.on('unresponsive', async () => {
      // Interrupt execution and collect call stack from unresponsive renderer
      logger.error('Renderer unresponsive start');
      const callStack = await webContents.mainFrame.collectJavaScriptCallStack();
      logger.error(`Renderer unresponsive js call stack\n ${callStack}`);
    });
  });

  app.on('activate', () => {
    const windowNames = windowService.getAllNames();
    if (windowNames.length === 0) {
      windowService.createMainWindow();
    } else {
      windowService.showAllWindows();
    }
  });

  app.on('window-all-closed', () => {
    if (!isMacOS) app.quit();
  });

  // macOS specific: handle protocol when app is already running
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleProtocolUrl(url);
  });

  const handleOpenUrl = (args: string[]) => {
    const url = args.find((arg) => arg.startsWith(APP_NAME_PROTOCOL));
    if (url) handleProtocolUrl(url);
  };

  // for windows to start with url
  handleOpenUrl(process.argv);

  // Listen for second instance
  app.on('second-instance', (_event, argv) => {
    windowService.showAllWindows();

    // Protocol handler for Windows/Linux
    // The commandLine is an array of strings where the last item might be the URL
    handleOpenUrl(argv);
  });

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window);
  });

  app.on('before-quit', async () => {
    app.isQuitting = true;
  });

  app.on('will-quit', async (e: Electron.Event) => {
    e.preventDefault();

    await analysisQueue.shutdown();
    await filmCmsTerminate();
    await fastifyService.stop();
    cecService.close();
    await pluginService.clean();
    logger.finish();

    app.exit(0);
  });

  // In this file you can include the rest of your app"s specific main process
  // code. You can also put them in separate files and require them here.
};

const main = async () => {
  setupEnv();
  setupApp();

  if (!app.requestSingleInstanceLock()) {
    app.quit();
    process.exit(0);
  } else {
    await fileStorage.initRequireDir();
    await dbService.init();
    // 启动时拉取合并一次云端正进度（cloud.sync 开关控制；不阻塞启动流程）
    void dbService.syncPullIfEnabled();
    // 追剧订阅定时检测（2h 一轮，延迟 30s 首检）
    subscribeService.start();
    await proxyManager.configureProxy(configManager.proxy);
    await fastifyService.start();

    // CEC/红外遥控（M2b-2）：主进程采集电视遥控器按键 → 经手机遥控 WS 通道中继给 TV 渲染层。
    // 复用 RemoteControlService 的 role=tv 长连：桌面 Electron TV 与浏览器 TV 页面都能收到。
    cecService.onKey = (key) => {
      remoteControlService.pushTvKey(key);
    };
    cecService.setEnabled(configManager.cec);

    appLocale.init();
    setupReady();

    runFunction(() => {
      // 恢复上次会话未完成的 KTV 分析任务（无 pending 时是 no-op）
      analysisQueue
        .restorePending()
        .catch((error) => logger.warn(`restorePending failed: ${(error as Error).message}`));
      // t3Py 等适配器依赖 uv 二进制，headless 模式可能未安装；失败仅记录，不产生未处理 rejection
      filmCmsSetup().catch((error) => logger.warn(`Film CMS setup failed: ${(error as Error).message}`));
      pluginService.autoLaunch();
    });
  }
};

main();
