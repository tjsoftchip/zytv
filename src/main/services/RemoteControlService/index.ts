import { randomBytes } from 'node:crypto';

import { loggerService } from '@logger';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { WebSocketServer } from 'ws';

const logger = loggerService.withContext('remote-control');

/** WS 升级路径：手机遥控页与 TV 渲染层都在这里连接 */
export const REMOTE_WS_PATH = '/remote/ws';

/** TV keymap 语义事件（与 src/renderer/src/tv/keymap.ts 的 TvKeyEvent 保持一致） */
const TV_KEY_EVENTS = new Set([
  'move-up',
  'move-down',
  'move-left',
  'move-right',
  'confirm',
  'back',
  'menu',
  'volume-up',
  'volume-down',
]);

const MAX_TEXT_LEN = 200;

/**
 * 手机遥控通道（M2b-1）：
 * - TV 渲染层连一条 role=tv 长连接（配对令牌校验），手机浏览器可连多条 role=remote；
 * - remote 发来的 key/text 事件原样中继给 tv 客户端（延迟 <300ms 局域网目标）；
 * - GET /remote/session 返回当前令牌与连接地址，供 TV 端二维码/配对码展示。
 */
class RemoteControlService {
  private static instance: RemoteControlService | null = null;
  private wss: WebSocketServer | null = null;
  /** 当前配对令牌（TV 展示、remote/tv 连接均需携带）；可随时轮换 */
  private token = randomBytes(6).toString('hex');

  private tvSocket: WebSocket | null = null;

  public static getInstance(): RemoteControlService {
    if (!RemoteControlService.instance) {
      RemoteControlService.instance = new RemoteControlService();
    }
    return RemoteControlService.instance;
  }

  public getToken(): string {
    return this.token;
  }

  /** 轮换令牌：旧连接全部断开（下一次扫码/输入新码重连） */
  public rotateToken(): string {
    this.token = randomBytes(6).toString('hex');
    this.closeSockets();
    return this.token;
  }

  /**
   * 接入 Fastify：注册 GET /remote/session（ready 前），并在 onReady 后把
   * WS 服务器挂到 fastify.server（ready 阶段 http server 才可用）。
   */
  public attach(fastify: FastifyInstance): void {
    fastify.get('/remote/session', async (_req, reply) => {
      return reply.code(200).send({
        code: 0,
        msg: 'ok',
        data: {
          token: this.token,
          wsUrl: `${REMOTE_WS_PATH}?role=tv&t=${this.token}`,
        },
      });
    });

    fastify.addHook('onReady', () => {
      if (this.wss) return;
      this.wss = new WebSocketServer({ server: fastify.server, path: REMOTE_WS_PATH });
      this.wss.on('connection', (socket, req) => this.handleConnection(socket, req.url ?? ''));
      logger.info(`Remote control WS listening at ${REMOTE_WS_PATH}`);
    });
  }

  public close(): void {
    this.closeSockets();
    this.wss?.close();
    this.wss = null;
  }

  private handleConnection(socket: WebSocket, rawUrl: string): void {
    const query = new URL(rawUrl, 'http://localhost').searchParams;
    if (query.get('t') !== this.token) {
      socket.close(4001, 'unauthorized');
      return;
    }
    const role = query.get('role') ?? '';
    if (role === 'tv') {
      // 仅保留最新一条 tv 连接（旧 TV 页刷新后断开）
      const prev = this.tvSocket;
      if (prev && prev.readyState === prev.OPEN) prev.close(4000, 'replaced');
      this.tvSocket = socket;
      logger.info('TV remote client connected');
      socket.on('close', () => {
        if (this.tvSocket === socket) this.tvSocket = null;
      });
      return;
    }
    if (role === 'remote') {
      socket.send(JSON.stringify({ t: 'hello', ok: true }));
      // 手机遥控器：消息中继给 TV（按键/翻页/输入法文本）
      socket.on('message', (data) => {
        this.relayFromRemote(data);
      });
      socket.on('close', () => {
        // remote 为短连接，无需登记
      });
      return;
    }
    socket.close(4002, 'bad role');
  }

  /** 校验并中继手机遥控事件（key/text）到 TV */
  private relayFromRemote(data: WebSocket.RawData): void {
    let msg: { t?: string; k?: unknown; v?: unknown };
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (!this.tvSocket || this.tvSocket.readyState !== this.tvSocket.OPEN) return;

    if (msg.t === 'key' && typeof msg.k === 'string' && TV_KEY_EVENTS.has(msg.k)) {
      this.tvSocket.send(JSON.stringify({ t: 'key', k: msg.k }));
      return;
    }
    if (msg.t === 'text' && typeof msg.v === 'string') {
      const text = msg.v.slice(0, MAX_TEXT_LEN);
      this.tvSocket.send(JSON.stringify({ t: 'text', v: text }));
    }
  }

  /**
   * 主进程本地按键源（CEC/红外遥控等）→ TV：与手机遥控 key 事件同通道投递，
   * 使桌面 Electron TV 与浏览器 TV 页面（role=tv WS 客户端）都能收到。
   */
  public pushTvKey(key: string): boolean {
    if (!this.tvSocket || this.tvSocket.readyState !== this.tvSocket.OPEN) return false;
    if (!TV_KEY_EVENTS.has(key)) return false;
    this.tvSocket.send(JSON.stringify({ t: 'key', k: key }));
    return true;
  }

  private closeSockets(): void {
    const sockets: WebSocket[] = [];
    if (this.tvSocket) sockets.push(this.tvSocket);
    this.wss?.clients.forEach((s) => sockets.push(s));
    for (const s of sockets) {
      try {
        s.close(4000, 'token rotated');
      } catch {
        // 忽略关闭异常
      }
    }
    this.tvSocket = null;
  }
}

export const remoteControlService = RemoteControlService.getInstance();
