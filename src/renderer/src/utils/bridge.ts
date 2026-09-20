/**
 * 桥接适配层：渲染层在 Electron 桌面模式走 IPC，在 Web/Server 模式走 HTTP。
 *
 * 桌面模式：window.electron.ipcRenderer.invoke(channel, ...args)
 * Web 模式：对应 HTTP 端点调用，或返回降级值（如打开路径 → no-op）
 *
 * 判定依据：window.electron 是否存在。
 */

import { PREFIX_API } from '@shared/config/env';
import { IPC_CHANNEL } from '@shared/config/ipcChannel';

const isElectron = typeof window !== 'undefined' && !!(window as any).electron;

const ipcInvoke = (...args: any[]): Promise<any> => {
  return (window as any).electron.ipcRenderer.invoke(...args);
};

const httpPost = async (url: string, body: any): Promise<any> => {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return resp.json();
};

const httpGet = async (url: string): Promise<any> => {
  const resp = await fetch(url);
  return resp.json();
};

export const bridge = {
  isElectron,

  /* ---------- 语音遥控（VoiceService） ---------- */
  /** whisper 就绪检查与按需下载（进度/完成经 VOICE_READY 通道推送） */
  voiceReady(model?: 'tiny' | 'base'): Promise<boolean> {
    return ipcInvoke(IPC_CHANNEL.VOICE_READY, model);
  },

  /** 转写 16k 单声道 wav（渲染层录音 ArrayBuffer → 识别文本） */
  voiceTranscribe(wav: ArrayBuffer): Promise<string> {
    return ipcInvoke(IPC_CHANNEL.VOICE_TRANSCRIBE, wav);
  },

  /** 语音组件就绪状态（binaryReady/modelReady/model） */
  voiceStatus(): Promise<{ binaryReady: boolean; modelReady: boolean; model: string }> {
    return ipcInvoke(IPC_CHANNEL.VOICE_STATUS);
  },

  /** 家长控制：删除 PIN（须 PIN 验证通过；同时关闭儿童模式） */
  parentalClearPin(pin: string): Promise<{ success: boolean }> {
    return ipcInvoke(IPC_CHANNEL.PARENTAL_CLEAR_PIN, pin);
  },

  /** 文件读取 */
  readFile(path: string): Promise<string> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.FS_FILE_READ, path);
    return httpPost(`${PREFIX_API}/v1/file/manage`, { path, op: 'read' }).then((r) => r.data ?? '');
  },

  /** 文件写入 */
  writeFile(path: string, content: string): Promise<boolean> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.FS_FILE_WRITE, path, content);
    return httpPost(`${PREFIX_API}/v1/file/manage`, { path, content, op: 'write' }).then((r) => r.code === 0);
  },

  /** 打开本地路径（Web 模式 no-op） */
  openPath(path: string): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.OPEN_PATH, path);
    return Promise.resolve();
  },

  /** 获取用户路径 */
  getPathUser(namespace: string): Promise<string> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.PATH_USER, namespace);
    return Promise.resolve('');
  },

  /** 获取系统路径 */
  getPathSystem(namespace: string): Promise<string> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.PATH_SYSTEM, namespace);
    return Promise.resolve('');
  },

  /** 路径拼接 */
  joinPath(...paths: string[]): Promise<string> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.PATH_JOIN, ...paths);
    return Promise.resolve(paths.join('/'));
  },

  /** 目录读取 */
  readDir(path: string, depth: number = 0, opts?: { directoriesOnly?: boolean }): Promise<string[]> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.FS_DIR_READ, path, depth, opts);
    // Web/Server 模式：走 Fastify GET /v1/file/list-dirs（与 IPC 侧语义一致）
    const params = new URLSearchParams({
      path,
      depth: String(depth),
      directoriesOnly: String(opts?.directoriesOnly ?? true),
    });
    return httpGet(`${PREFIX_API}/v1/file/list-dirs?${params.toString()}`).then((r) => r.data?.dirs ?? []);
  },

  /** 文件存在判断 */
  exist(path: string): Promise<boolean> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.FS_EXIST, path);
    return Promise.resolve(false);
  },

  /** 打开外部播放器（Web 模式 no-op）；headers 用于需 Referer/UA 校验的站点（mpv 等支持注入） */
  callPlayer(_player: string, _url: string, _headers?: Record<string, any>): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.CALL_PLAYER, _player, _url, _headers ?? {});
    return Promise.resolve();
  },

  /** mpv 外置播放器控制（Web 模式 no-op） */
  mpvControl(action: string, payload?: any): Promise<any> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.MPV_CONTROL, action, payload);
    return Promise.resolve(false);
  },

  /** 订阅 mpv 播放状态；返回退订函数 */
  onMpvStatus(cb: (status: any) => void): () => void {
    if (!isElectron) return () => undefined;
    const handler = (_event: any, status: any) => cb(status);
    (window as any).electron.ipcRenderer.on(IPC_CHANNEL.MPV_STATUS, handler);
    return () => (window as any).electron.ipcRenderer.removeListener(IPC_CHANNEL.MPV_STATUS, handler);
  },

  /** 通知主进程当前界面模式（true=TV 界面，false=桌面界面）：内嵌渲染等行为与实际界面保持一致 */
  notifyTvMode(enabled: boolean): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.TV_MODE_CHANGE, enabled);
    return Promise.resolve();
  },

  /** 系统关机（TV 模式电源按钮；Web 模式 no-op） */
  systemShutdown(): Promise<boolean> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.SYSTEM_SHUTDOWN);
    return Promise.resolve(false);
  },

  /** 打开播放器窗口 */
  openPlayerWindow(): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.WINDOW_PLAYER);
    // Web 模式：跳转 /player 路由（hash 模式，不刷新页面，storePlayer 状态保留）
    window.location.hash = '#/player';
    return Promise.resolve();
  },

  /** 打开主窗口 */
  openMainWindow(): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.WINDOW_MAIN);
    // Web 模式：跳转回主界面（hash 模式，不刷新页面）
    window.location.hash = '#/film';
    return Promise.resolve();
  },

  /** 打开浏览器窗口 */
  openBrowserWindow(url: string): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.WINDOW_BROWSER, url);
    window.open(url, '_blank');
    return Promise.resolve();
  },

  /** 设置变更 */
  changeLang(lang: string): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.CHANGE_LANG, lang);
    return Promise.resolve();
  },

  changeZoom(zoom: number): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.CHANGE_ZOOM, zoom);
    return Promise.resolve();
  },

  changeDns(doc: any): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.APP_DNS, doc);
    return Promise.resolve();
  },

  changeProxy(...args: any[]): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.APP_PROXY, ...args);
    return Promise.resolve();
  },

  /** 文件选择对话框（Web 模式用 <input type="file">） */
  selectFileDialog(options: any): Promise<string[]> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.FILE_SELECT_FILE_DIALOG, options);
    return Promise.resolve([]);
  },

  /** 文件保存对话框 */
  saveFileDialog(content: string, options: any): Promise<{ status: boolean; path?: string }> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.FILE_SELECT_FILE_WRITE, content, options);
    return Promise.resolve({ status: false });
  },

  /** 文件夹选择对话框 */
  selectFolderDialog(options: any): Promise<string> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.FILE_SELECT_FOLDER_DIALOG, options);
    return Promise.resolve('');
  },

  /** 文件夹读取对话框 */
  selectFolderRead(options: any): Promise<string[]> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.FILE_SELECT_FOLDER_READ, options);
    return Promise.resolve([]);
  },

  /** 事件监听（Web 模式大部分无对应） */
  on(channel: string, callback: (...args: any[]) => void): void {
    if (isElectron) (window as any).electron.ipcRenderer.on(channel, callback);
  },

  removeAllListeners(channel: string): void {
    if (isElectron) (window as any).electron.ipcRenderer.removeAllListeners(channel);
  },

  /** 窗口控制 */
  closeWindow(): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.WINDOW_CLOSE);
    return Promise.resolve();
  },

  minWindow(): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.WINDOW_MIN);
    return Promise.resolve();
  },

  maxWindow(): Promise<void> {
    if (isElectron) return ipcInvoke(IPC_CHANNEL.WINDOW_MAX);
    return Promise.resolve();
  },
};
