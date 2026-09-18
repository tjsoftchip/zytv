import type { Buffer } from 'node:buffer';
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import type { Socket } from 'node:net';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loggerService } from '@logger';
import { isLinux } from '@main/utils/systemInfo';
import { LOG_MODULE } from '@shared/config/logger';

const logger = loggerService.withContext(LOG_MODULE.APP_SERVICE);

/** mpv 启动 IPC server 的等待上限（ms） */
const SOCKET_WAIT_MS = 3000;
/** 状态轮询间隔（ms） */
const POLL_INTERVAL_MS = 1000;
/** 单条命令响应超时（ms） */
const COMMAND_TIMEOUT_MS = 5000;
/** 播放启动校验：等待"真正开始加载"的宽限（ms） */
const STARTUP_WAIT_MS = 8000;
/** 启动校验轮询间隔（ms） */
const STARTUP_POLL_MS = 500;

/** play() 附加选项 */
export interface IMpvPlayOptions {
  /** X11 窗口 id：传入后 mpv 内嵌渲染到该窗口（TV 模式消除独立窗口、保住主窗口焦点） */
  wid?: number;
  /** 直播流：关闭 keep-open，流中断即退出并上报 running:false */
  isLive?: boolean;
  /**
   * 热切换：进程存活时 loadfile replace 原地换 URL（不杀进程不重建窗口）。
   * 直播换台用——与内置播放器"不关播放器直接切台"体验一致。
   */
  hot?: boolean;
}

/** 引用安全：与 CALL_PLAYER 同款规则（headers 值可能含空格/引号） */
function quoteHeader(value: string): string {
  if (!value) return `""`;
  const trimmed = value.trim();
  const first = trimmed[0];
  const last = trimmed.at(-1);
  if (first === `'` && last === `'`) return `"${trimmed.slice(1, -1)}"`;
  if (first === `"` && last === `"`) return trimmed;
  return `"${trimmed.replace(/^['"]|['"]$/g, '')}"`;
}

/**
 * 组装 mpv 启动参数（纯函数，便于单测）。
 * 网络健壮性：http(s)/rtsp 超时、rtsp 强制 tcp、直播/点播缓存缓冲。
 */
export function buildMpvArgs(
  url: string,
  headers?: Record<string, any>,
  opts: IMpvPlayOptions = {},
  socketPath: string = join(tmpdir(), `zyfun-mpv-${randomUUID()}.sock`),
): string[] {
  const args = [
    '--no-terminal',
    `--input-ipc-server=${socketPath}`,
    // 直播流断流即退出（状态回传渲染层可自动换源）；文件保留末帧便于回看
    `--keep-open=${opts.isLive ? 'no' : 'yes'}`,
    '--save-position-on-quit=no',
    // 网络健壮性：避免 http(s) 源长时间无响应导致"打不开/卡死"
    '--network-timeout=15',
    '--cache=yes',
    // 优先硬件解码：auto-safe 只在驱动确信可用时启用（VAAPI/VDPAU/NVDEC…），
    // 失败自动回退软解，不需要按平台探测。
    // Linux 上 v4l2_request（RK3399 hantro-vpu）等驱动不支持零拷贝导出
    // （mpv 报 "DR failed - disabling" 回退软解），需用 copy 模式：
    // 硬解后拷回内存，VPU 真实参与解码（VPU 中断实测增长）。x86 VAAPI 同样可用。
    `--hwdec=${isLinux ? 'vaapi-copy,auto-safe' : 'auto-safe'}`,
  ];

  // 独立窗口模式（非 --wid 内嵌）：默认最大化启动
  if (opts.wid === undefined) {
    args.push('--window-maximized=yes');
  }

  // 内嵌播放：渲染进指定 X11 窗口，不再弹独立窗口；同时不抢焦点，
  // 保证遥控/键盘事件仍落在 Electron 主窗口（TV 遥控键路由的前提）
  if (opts.wid !== undefined && Number.isFinite(opts.wid)) {
    args.push(`--wid=${opts.wid}`);
    args.push('--focus-on-open=no');
    // 强制 gpu vo 走 X11 EGL 上下文：Wayland 会话下 mpv 的 gpu vo 默认选
    // wayland context，而 mpv 的 Wayland 后端不支持 --wid（静默忽略并渲染到
    // 独立 Wayland surface，表现为"独立窗口"）；x11egl 才会把视频画进 wid 窗口。
    // 即使剥离 WAYLAND_DISPLAY，mpv 仍会经 XDG_RUNTIME_DIR 默认 socket 连上
    // Wayland，故必须显式指定 context。
    args.push('--vo=gpu');
    args.push('--gpu-context=x11egl');
    // 内嵌时 mpv 不处理任何键盘输入：X 焦点偶尔落在 mpv 子窗口上时（点击视频区），
    // 默认键位会吞掉按键（q 直接退出视频），渲染层控制键全部失灵。禁默认绑定 +
    // vo 键盘后，误入 mpv 的按键被丢弃，焦点由主进程 blur 补焦拉回 Electron。
    args.push('--input-default-bindings=no');
    args.push('--input-vo-keyboard=no');
    args.push('--osc=no');
  }
  // RTSP 源强制 TCP（部分 IPTV 源 UDP 不稳）
  if (typeof url === 'string' && url.toLowerCase().startsWith('rtsp://')) {
    args.push('--rtsp-transport=tcp');
  }

  const headerArgs = Object.entries(headers ?? {})
    .filter(([k, v]) => !!k && typeof v === 'string' && v !== '')
    .map(([k, v]) => `--http-header-fields=${quoteHeader(`${k}: ${v}`)}`);
  args.push(...headerArgs);
  args.push(url);
  return args;
}

export interface IMpvStatus {
  running: boolean;
  duration: number;
  position: number;
  paused: boolean;
  volume: number;
  muted: boolean;
  /** 是否内嵌渲染（wid 模式；渲染层据此把 OSD 消息路由到 mpv show-text） */
  embedded: boolean;
  /** 会话结束时置位：mpv end-file reason=quit/stop（用户主动 q/关窗），渲染层据此不自动换源重开 */
  userClosed?: boolean;
  /**
   * 独立窗口按键回传（input.conf script-message zyfun-key）：
   * up/down/volume-up/volume-down/mute——mpv 窗口持焦点时 Electron 收不到按键，
   * 经此回传渲染层走与内置播放器一致的语义处理（换台/换集/音量）。
   */
  key?: string;
  /** 独立窗口数字键回传（zyfun-digit）：'0'-'9'，直播数字选台用 */
  digit?: string;
}

/** mpv track-list 中的一条轨道（KTV 视频源：伴音/原声切换 + 内嵌字幕开关） */
export interface IMpvTrack {
  /** mpv 轨道 id（aid/sid 使用） */
  id: number;
  type: 'audio' | 'video' | 'sub';
  /** 轨道语言（ffprobe/mp4 元数据） */
  lang?: string;
  /** 轨道标题（KTV 文件常标注"伴音"/"原声"/"伴奏"等） */
  title?: string;
  defaultTrack: boolean;
  selected: boolean;
}

const EMPTY_STATUS: IMpvStatus = {
  running: false,
  duration: 0,
  position: 0,
  paused: true,
  volume: 100,
  muted: false,
  embedded: false,
};

interface IMpvCommandResponse {
  request_id?: number;
  error?: string;
  data?: unknown;
  /** mpv JSON IPC 事件推送（如 end-file） */
  event?: string;
  /** end-file 原因：quit/stop=用户主动退出；eof/error/redirect=流结束或异常 */
  reason?: string;
  /** client-message 事件参数（input.conf script-message zyfun-key/zyfun-digit） */
  args?: unknown[];
}

/**
 * mpv 外置播放器管理：spawn + IPC socket 控制 + 状态轮询回写。
 * TV 模式遥控键、桌面进度同步均走此服务。
 */
class MpvPlayerService {
  private static instance: MpvPlayerService | null = null;
  private proc: ChildProcess | null = null;
  private socket: Socket | null = null;
  private socketPath = '';
  /** 附加键位绑定文件（ESC→quit，与遥控"返回"对齐） */
  private inputConfPath = '';
  private pollTimer: NodeJS.Timeout | null = null;
  private buf = '';
  private requestSeq = 0;
  private pending = new Map<
    number,
    { resolve: (v: IMpvCommandResponse) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >();

  private listeners = new Set<(status: IMpvStatus) => void>();
  private lastStatus: IMpvStatus = { ...EMPTY_STATUS };
  /** mpv end-file reason=quit/stop 时置位：本次退出由用户主动触发（渲染层据此不自动换源） */
  private userClosed = false;
  /** SIGTERM 宽限期兜底定时器：mpv 卡死（如 video 切换中 EGL 抖动）不响应 TERM 时强杀 */
  private killTimer: NodeJS.Timeout | null = null;
  /** 独立窗口按键回传缓存（client-message → 下一次 pollStatus 随状态广播） */
  private pendingKey = '';
  private pendingDigit = '';
  /** video 属性最新目标态（null=未知）：去重快速 videoOff/videoOn 风暴 */
  private videoState: boolean | null = null;
  /** video 命令串行队列：进行中时后续请求合并为"按最新目标态执行一次" */
  private videoQueue: Promise<void> = Promise.resolve();

  public static getInstance(): MpvPlayerService {
    if (!MpvPlayerService.instance) MpvPlayerService.instance = new MpvPlayerService();
    return MpvPlayerService.instance;
  }

  public isRunning(): boolean {
    return !!this.proc;
  }

  public getStatus(): IMpvStatus {
    return this.lastStatus;
  }

  public onStatus(cb: (status: IMpvStatus) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private locateMpv(): string {
    if (existsSync('/usr/bin/mpv')) return '/usr/bin/mpv';
    if (existsSync('/usr/local/bin/mpv')) return '/usr/local/bin/mpv';
    return 'mpv';
  }

  /**
   * 播放：spawn mpv + 建立 IPC 连接 + 校验真正开始加载 + 启动状态轮询。
   * 返回 false 表示启动/加载失败（mpv 未安装、URL 打不开、超时等），渲染层据此提示/换源。
   */
  public async play(url: string, headers?: Record<string, any>, opts: IMpvPlayOptions = {}): Promise<boolean> {
    if (!url) return false;
    // 热切换（直播换台）：进程存活且不在内嵌/独立窗口差异态时，loadfile replace
    // 原地换 URL——不杀进程、不重建窗口、不闪屏，与内置播放器切台体验一致。
    // 失败（进程已死/命令超时）回退完整重启路径。
    if (opts.hot && this.proc && this.socket && this.lastStatus.embedded === (opts.wid !== undefined)) {
      try {
        const headerArgs = Object.entries(headers ?? {})
          .filter(([k, v]) => !!k && typeof v === 'string' && v !== '')
          .map(([k, v]) => `--http-header-fields=${quoteHeader(`${k}: ${v}`)}`);
        const loadCommand: Array<string | number | boolean | null | Record<string, unknown>> = [
          'loadfile',
          url,
          'replace',
        ];
        // 每源独立的 Referer/UA 等请求头经 options.http_header_fields 随 loadfile 注入
        if (headerArgs.length) loadCommand.push(null, { http_header_fields: headerArgs });
        await this.sendCommand(loadCommand);
        // 清掉上一会话的用户关闭标记（换台视为新会话）
        this.userClosed = false;
        logger.info(`[MpvPlayer] hot-switch loaded: ${url.slice(0, 120)}`);
        return true;
      } catch (error) {
        logger.warn(`[MpvPlayer] hot-switch failed, full restart: ${(error as Error).message}`);
      }
    }
    // 内部重启：静默清理，不广播 running:false——避免渲染层把"换集重启"误判为"会话结束"
    // （旧实现 play() 内先调 stop() 会推 running:false，TV 端 mpvActive 被立刻清掉导致遥控键路由失效）
    this.reset(false);
    // 新会话开始：清掉上一会话的用户关闭标记
    this.userClosed = false;

    const mpvPath = this.locateMpv();
    this.socketPath = join(tmpdir(), `zyfun-mpv-${randomUUID()}.sock`);
    // 附加键位绑定：退出 + 遥控键回传。mpv 默认键位只有 q 退出（ESC 未绑定），
    // 独立窗口模式下键盘/蓝牙遥控的按键直接落在 mpv 窗口上，Electron 收不到——
    // 需要与内置播放器对齐的键位经 script-message 回传渲染层（zyfun-key/zyfun-digit）：
    //   退出：ESC / BS（Backspace，TV 返回键）/ XF86Back（部分遥控返回键）
    //   回传：UP/DOWN（直播换台、影视上下集）、XF86Audio*（音量/静音）、数字键（选台）
    // LEFT/RIGHT/SPACE 等保留 mpv 原生键位（快进快退/暂停），无需回传。
    // 均与 q 等价（end-file reason=quit → userClosed）。--input-conf 是附加
    // （非 --input-default-bindings=no 的替换），mpv 其余自带快捷键全部保留。
    this.inputConfPath = join(tmpdir(), `zyfun-mpv-${randomUUID()}-input.conf`);
    try {
      const inputConf = [
        'ESC quit',
        'BS quit',
        'XF86Back quit',
        'UP script-message zyfun-key up',
        'DOWN script-message zyfun-key down',
        'XF86AudioRaiseVolume script-message zyfun-key volume-up',
        'XF86AudioLowerVolume script-message zyfun-key volume-down',
        'XF86AudioMute script-message zyfun-key mute',
        ...Array.from({ length: 10 }, (_, i) => `${i} script-message zyfun-digit ${i}`),
      ].join('\n');
      writeFileSync(this.inputConfPath, `${inputConf}\n`, 'utf8');
    } catch (error) {
      logger.warn(`[MpvPlayer] write input-conf failed: ${(error as Error).message}`);
      this.inputConfPath = '';
    }
    const args = buildMpvArgs(url, headers, opts, this.socketPath);
    if (this.inputConfPath) args.push(`--input-conf=${this.inputConfPath}`);
    // 内嵌态透出给渲染层：TV 模式下 OSD 走 mpv show-text，避免独立窗口焦点问题
    this.lastStatus.embedded = opts.wid !== undefined && Number.isFinite(opts.wid);

    logger.debug(`[MpvPlayer] spawn: ${mpvPath} ${args.join(' ')}`);
    try {
      // 内嵌（--wid）模式下剥离子进程的 Wayland 环境：mpv 检测到 WAYLAND_DISPLAY
      // 会优先走 Wayland 视频输出，而其 Wayland 后端不支持 --wid 内嵌（静默忽略、
      // 创建独立窗口）；剥离后 mpv 退回 X11/XWayland 输出，--wid 才生效。
      // 独立窗口模式不受影响（Wayland 下 mpv 原生窗口体验更好）。
      const env = { ...process.env };
      if (opts.wid !== undefined) {
        delete env.WAYLAND_DISPLAY;
        delete env.XDG_SESSION_TYPE;
      }
      // 捕获 stderr：mpv 加载失败/协议报错都从这里暴露，便于定位"打不开"根因
      this.proc = spawn(mpvPath, args, { stdio: ['ignore', 'pipe', 'pipe'], env });
    } catch (error) {
      logger.error(`[MpvPlayer] spawn failed: ${(error as Error).message}`);
      this.proc = null;
      return false;
    }

    const proc = this.proc;
    proc.stderr?.on('data', (chunk: Buffer) => {
      const line = chunk.toString('utf8').trim();
      if (line) logger.debug(`[MpvPlayer] stderr: ${line.slice(0, 500)}`);
    });
    // 换代保护：仅当仍是当前进程时才清理——旧进程被 reset() 杀掉后的 exit 事件
    // 不得清掉新进程的 this.proc 引用（否则 stop() 失效、isRunning 误报）
    proc.on('exit', (code) => {
      logger.info(`[MpvPlayer] exited with code ${code}`);
      if (this.proc === proc) this.cleanup();
    });
    proc.on('error', (error) => {
      logger.error(`[MpvPlayer] process error: ${error.message}`);
      if (this.proc === proc) this.cleanup();
    });

    const connected = await this.waitForSocket();
    if (!connected) {
      await this.stop();
      return false;
    }

    // 校验"真正开始加载"：URL 打不开时 mpv 会一直 idle，这里在宽限内轮询 idle-active
    const started = await this.waitForStartup();
    if (!started) {
      logger.warn(`[MpvPlayer] startup check failed, stop: ${url.slice(0, 120)}`);
      await this.stop();
      return false;
    }

    this.startPolling();
    return true;
  }

  private waitForSocket(): Promise<boolean> {
    const deadline = Date.now() + SOCKET_WAIT_MS;
    return new Promise((resolve) => {
      const tryConnect = (): void => {
        if (this.socket) return resolve(true);
        if (!existsSync(this.socketPath)) {
          if (Date.now() > deadline || !this.proc) return resolve(false);
          setTimeout(tryConnect, 100);
          return;
        }
        const sock = createConnection(this.socketPath);
        sock.setNoDelay(true);
        sock.on('connect', () => {
          this.socket = sock;
          sock.on('data', (chunk: Buffer) => this.onData(chunk));
          sock.on('error', (e) => logger.warn(`[MpvPlayer] socket error: ${e.message}`));
          sock.on('close', () => {
            if (this.socket === sock) this.socket = null;
          });
          resolve(true);
        });
        sock.on('error', () => {
          if (Date.now() > deadline || !this.proc) return resolve(false);
          sock.destroy();
          setTimeout(tryConnect, 100);
        });
      };
      tryConnect();
    });
  }

  /**
   * mpv JSON IPC 布尔属性归一化：JSON IPC 会把 yes/no 属性转成布尔
   * （实测 idle-active 返回 false=播放中、pause 返回 true=已暂停），
   * 但老版本/部分属性可能仍是字符串 "yes"/"no"，这里两者都兼容。
   */
  private static isYes(data: unknown): boolean {
    return data === true || data === 'yes';
  }

  /**
   * 启动校验：轮询 idle-active。mpv 成功加载（或正在缓冲）时 idle-active=no(false)；
   * URL 打不开/协议错误时保持 idle=yes(true)，宽限结束仍未离开 idle 视为失败。
   */
  private waitForStartup(): Promise<boolean> {
    const deadline = Date.now() + STARTUP_WAIT_MS;
    return new Promise((resolve) => {
      const check = async (): Promise<void> => {
        if (!this.proc || !this.socket) return resolve(false);
        try {
          const resp = await this.sendCommand(['get_property', 'idle-active']);
          // idle-active：JSON IPC 返回布尔 false=播放中；字符串 "no" 同义
          if (resp.data === false || resp.data === 'no') return resolve(true);
        } catch {
          /* 进程刚起、命令未就绪：继续轮询 */
        }
        if (Date.now() > deadline || !this.proc) return resolve(false);
        setTimeout(() => void check(), STARTUP_POLL_MS);
      };
      void check();
    });
  }

  private onData(chunk: Buffer): void {
    this.buf += chunk.toString('utf8');
    let idx = this.buf.indexOf('\n');
    while (idx >= 0) {
      const line = this.buf.slice(0, idx).trim();
      this.buf = this.buf.slice(idx + 1);
      if (!line) {
        idx = this.buf.indexOf('\n');
        continue;
      }
      try {
        const msg = JSON.parse(line) as IMpvCommandResponse;
        // mpv 主动事件推送：end-file reason=quit/stop 表示用户主动退出（q 键/关窗），
        // 区别于直播断流（error）与播完（eof）——渲染层据此决定是否自动换源重开
        if (msg.event === 'end-file' && (msg.reason === 'quit' || msg.reason === 'stop')) {
          this.userClosed = true;
        }
        // 独立窗口按键回传（input.conf script-message）：随下一次状态轮询广播给渲染层
        if (msg.event === 'client-message') {
          const args = (msg.args as unknown[] | undefined) ?? [];
          const names = args.map((a) => String(a));
          if (names[0] === 'zyfun-key' && names[1]) {
            this.pendingKey = names[1];
          } else if (names[0] === 'zyfun-digit' && names[1]) {
            this.pendingDigit = names[1];
          }
        }
        if (msg.request_id !== undefined) {
          const waiter = this.pending.get(msg.request_id);
          if (waiter) {
            this.pending.delete(msg.request_id);
            clearTimeout(waiter.timer);
            msg.error === 'success' ? waiter.resolve(msg) : waiter.reject(new Error(msg.error ?? 'mpv error'));
          }
        }
      } catch {
        /* 非 JSON 忽略 */
      }
      idx = this.buf.indexOf('\n');
    }
  }

  // mpv JSON IPC 的 command 元素是 mpv_node（任意 JSON 值）：
  // 数值/布尔属性（volume/mute/video/aid/sid…）必须传原生类型，传字符串报
  // unsupported format for accessing property；loadfile 的 options 则是嵌套对象
  private sendCommand(
    command: Array<string | number | boolean | null | Record<string, unknown>>,
  ): Promise<IMpvCommandResponse> {
    return new Promise((resolve, reject) => {
      if (!this.socket) return reject(new Error('mpv not connected'));
      const id = ++this.requestSeq;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('mpv timeout'));
      }, COMMAND_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.write(`${JSON.stringify({ command, request_id: id })}\n`);
    });
  }

  // ---- 公共控制命令 ----

  public async togglePlay(): Promise<void> {
    await this.sendCommand(['cycle', 'pause']);
  }

  public async seek(position: number): Promise<void> {
    await this.sendCommand(['seek', String(position), 'absolute']);
  }

  // JSON IPC 的 set_property 以 NODE 格式下发：数值/布尔属性必须传原生 JSON 类型，
  // 传字符串（"100"/"yes"）会报 unsupported format for accessing property
  public async setVolume(volume: number): Promise<void> {
    await this.sendCommand(['set_property', 'volume', Math.max(0, Math.min(130, volume))]);
  }

  public async setMute(muted: boolean): Promise<void> {
    await this.sendCommand(['set_property', 'mute', !!muted]);
  }

  /** 内嵌模式下把 OSD 文本推到 mpv 显示（渲染层的音量/频道提示经此透传） */
  public async showText(text: string, durationMs = 2000): Promise<void> {
    if (!text) return;
    await this.sendCommand(['show-text', text.slice(0, 200), String(durationMs)]);
  }

  /**
   * 内嵌模式下开关视频输出：X11 子窗口由 mpv vo 持有并永远盖在 HTML 之上，
   * video=no 时 mpv 销毁子窗口（HTML 控制栏露出），video=yes 时重建。
   * 用于控制栏/面板呼出时让位。
   */
  public async setVideo(enabled: boolean): Promise<void> {
    this.videoState = enabled;
    // 去重合并：同一目标态直接短路（hideControls 自动 videoOn 紧跟手动 videoOff 时，
    // 只有最终目标态下发一次，避免 video=no/yes 快速往返触发 X11 子窗口反复
    // 销毁/重建 + EGL 上下文抖动——这是 mpv 卡死不响应 SIGTERM 的根因场景）
    const run = async (): Promise<void> => {
      const target = this.videoState;
      if (target === null) return;
      const desired = target ? 'yes' : 'no';
      const resp = await this.sendCommand(['get_property', 'video']);
      const current = MpvPlayerService.isYes(resp.data) ? 'yes' : 'no';
      if (current !== desired) {
        await this.sendCommand(['set_property', 'video', target]);
      }
      // 不回写 videoState：排队期间新目标态可能已更新（on→off→on 合并后
      // 旧 run 的"回写"会把最新目标冲掉，后续命令直接短路）
    };
    this.videoQueue = this.videoQueue.then(run, run);
    return this.videoQueue;
  }

  /**
   * 按键转发：把遥控/渲染层按键按 mpv 键位规则注入（等价用户在 mpv 窗口按键），
   * 走 mpv 自带 keybind（RIGHT=快进 10s、LEFT=快退、SPACE=暂停、m=静音…）。
   * 独立窗口模式下遥控事件落在 Electron 主窗口，经此转发后行为与物理键盘一致。
   */
  public async keypress(name: string): Promise<void> {
    await this.sendCommand(['keypress', name]);
  }

  /** 枚举容器内轨道（track-list）：KTV 视频源据此做伴音/原声切换与字幕开关 */
  public async getTracks(): Promise<IMpvTrack[]> {
    try {
      const resp = await this.sendCommand(['get_property', 'track-list']);
      const list = resp.data;
      if (!Array.isArray(list)) return [];
      return list
        .filter((t: any) => t && typeof t.id === 'number')
        .map((t: any) => ({
          id: t.id,
          type: t.type === 'video' ? 'video' : t.type === 'sub' ? 'sub' : 'audio',
          lang: typeof t.lang === 'string' ? t.lang : undefined,
          title: typeof t.title === 'string' ? t.title : undefined,
          defaultTrack: !!t.default,
          selected: !!t.selected,
        }));
    } catch {
      return [];
    }
  }

  /** 切换音频轨（aid；KTV 视频源：伴音/原声轨道之间切换） */
  public async setAudioTrack(id: number): Promise<void> {
    await this.sendCommand(['set_property', 'aid', id]);
  }

  /** 切换字幕轨（sid；'no' = 关闭，内嵌歌词字幕开关） */
  public async setSubtitleTrack(id: number | 'no'): Promise<void> {
    await this.sendCommand(['set_property', 'sid', id === 'no' ? 'no' : id]);
  }

  // ---- 状态轮询 ----

  private async pollStatus(): Promise<void> {
    if (!this.socket) return;
    try {
      const [position, duration, pause, volume, mute] = await Promise.all([
        this.sendCommand(['get_property', 'time-pos']),
        this.sendCommand(['get_property', 'duration']),
        this.sendCommand(['get_property', 'pause']),
        this.sendCommand(['get_property', 'volume']),
        this.sendCommand(['get_property', 'mute']),
      ]);
      this.lastStatus = {
        running: true,
        position: Number(position.data ?? 0),
        duration: Number(duration.data ?? 0),
        paused: MpvPlayerService.isYes(pause.data),
        volume: Number(volume.data ?? 100),
        muted: MpvPlayerService.isYes(mute.data),
        // 轮询只刷新播放进度，内嵌态保持 play() 时设定的值
        embedded: this.lastStatus.embedded,
      };
      // 独立窗口按键/数字键回传：随本次状态广播透出（消费后即清，避免重复触发）
      if (this.pendingKey) {
        this.lastStatus.key = this.pendingKey;
        this.pendingKey = '';
      }
      if (this.pendingDigit) {
        this.lastStatus.digit = this.pendingDigit;
        this.pendingDigit = '';
      }
      this.emitStatus();
      // 广播后立即摘除一次性字段（key/digit 只对当次广播有效）
      delete this.lastStatus.key;
      delete this.lastStatus.digit;
    } catch {
      /* 轮询失败忽略 */
    }
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollTimer = setInterval(() => void this.pollStatus(), POLL_INTERVAL_MS);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private emitStatus(): void {
    for (const cb of this.listeners) cb(this.lastStatus);
  }

  /** 停止：关闭 socket → kill 进程 → 清理状态（对外停止会广播 running:false） */
  public async stop(): Promise<void> {
    this.reset(true);
  }

  /**
   * 清理并可选广播状态。emit=false 用于 play() 内部重启（换集/换源），
   * 避免渲染层把重启误判为会话结束而清掉 mpvActive（遥控键路由失效的根因之一）。
   */
  private reset(emit: boolean): void {
    this.stopPolling();
    this.pendingKey = '';
    this.pendingDigit = '';
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {}
      this.socket = null;
    }
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(new Error('stopped'));
    }
    this.pending.clear();
    // 会话重建：丢弃旧 video 队列与目标态（旧 run 会因 socket 销毁而 reject，
    // 其 IPC 调用方仍持有对应 promise 并 catch，不会悬空）
    this.videoState = null;
    this.videoQueue = Promise.resolve();
    this.killMpvProcess();
    try {
      if (existsSync(this.socketPath)) unlinkSync(this.socketPath);
    } catch {}
    this.socketPath = '';
    try {
      if (this.inputConfPath && existsSync(this.inputConfPath)) unlinkSync(this.inputConfPath);
    } catch {}
    this.inputConfPath = '';
    this.lastStatus = { ...EMPTY_STATUS };
    if (emit) this.emitStatus();
  }

  /**
   * 终止 mpv 进程：先 SIGTERM 优雅退出，宽限期后仍存活则 SIGKILL 强杀。
   * 兜底场景：video=no/yes 快速切换中 mpv 在 X11 子窗口/EGL 上下文重分配里卡死，
   * 不响应 TERM——残留进程仍持有 wid 的 GL 资源，下次 play() spawn 新 mpv 抢同一
   * XID 时两个进程互锁，整个播放器会话卡死。
   */
  private killMpvProcess(): void {
    if (this.killTimer) {
      clearTimeout(this.killTimer);
      this.killTimer = null;
    }
    if (!this.proc) return;
    const proc = this.proc;
    this.proc = null;
    try {
      proc.kill('SIGTERM');
    } catch {}
    if (typeof proc.pid === 'number') {
      // 注意：proc.killed 在 kill() 调用后即置 true，不能用来判断存活；
      // 对已退出进程 process.kill 抛 ESRCH（catch 兜住），等价 no-op
      const pid = proc.pid;
      this.killTimer = setTimeout(() => {
        this.killTimer = null;
        try {
          process.kill(pid, 'SIGKILL');
        } catch {}
      }, 3000);
    }
  }

  /** 进程退出/错误：同步清理并广播 running:false（渲染层据此保存续播/换源） */
  private cleanup(): void {
    this.stopPolling();
    this.proc = null;
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {}
      this.socket = null;
    }
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(new Error('exited'));
    }
    this.pending.clear();
    try {
      if (existsSync(this.socketPath)) unlinkSync(this.socketPath);
    } catch {}
    this.socketPath = '';
    try {
      if (this.inputConfPath && existsSync(this.inputConfPath)) unlinkSync(this.inputConfPath);
    } catch {}
    this.inputConfPath = '';
    this.lastStatus = { ...EMPTY_STATUS, userClosed: this.userClosed };
    this.emitStatus();
  }

  public async cleanupAll(): Promise<void> {
    await this.stop();
  }
}

export const mpvPlayerService = MpvPlayerService.getInstance();
