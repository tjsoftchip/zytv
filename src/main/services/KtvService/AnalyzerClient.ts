/**
 * AnalyzerClient —— 移植自 Nightingale `app-core/src/analyzer.rs` 的
 * spawn_server / connect_and_authenticate / send_and_monitor。
 *
 * 负责拉起 `resources/ktvPyBase/server.py`（uv 创建的 .venv），
 * 解析 stdout 握手行，建立 TCP 回环连接并交换 NDJSON 消息：
 *
 *   握手：子进程 stdout 首行 {"event":"ready","port":N,"token":"...","device":"..."}
 *   连接：TCP 127.0.0.1:port → {"type":"hello","token":...} → {"type":"hello_ack"}
 *   请求：{"type":"analyze","hash":...,"audio_path":...,"cache_path":...,...}
 *   事件：{"type":"progress","pct":N,"msg":...} / {"type":"done","hash":...}
 *   错误：{"type":"error","kind":"oom"|"generic","msg":...}
 *   退出：{"type":"quit"}
 */

import type { Buffer } from 'node:buffer';
import type { ChildProcessByStdio } from 'node:child_process';
import { spawn } from 'node:child_process';
import type { Socket } from 'node:net';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

import { loggerService } from '@logger';
import { pathExist } from '@main/utils/file';
import { APP_KTV_PATH, APP_PUBLIC_PATH, HOME_BIN_PATH } from '@main/utils/path';
import { getBinaryName, killPid } from '@main/utils/process';
import { isWindows } from '@main/utils/systemInfo';
import { LOG_MODULE } from '@shared/config/logger';

const logger = loggerService.withContext(LOG_MODULE.KTV);

/** 握手超时（毫秒） */
const HANDSHAKE_TIMEOUT_MS = 30_000;

export interface IAnalyzerHandshake {
  port: number;
  token: string;
  device: string | null;
}

export interface IAnalyzeParams {
  hash: string;
  audioPath: string;
  cachePath: string;
  model?: string;
  separator?: 'karaoke' | 'demucs';
  engine?: 'whisper' | 'parakeet';
  alignBackend?: 'whisperx' | 'ctc' | 'qwen';
  beamSize?: number;
  batchSize?: number;
  lyricsPath?: string | null;
  language?: string | null;
  skipTranscription?: boolean;
  skipSeparation?: boolean;
}

export type AnalyzerEvent =
  | { type: 'progress'; pct: number; msg: string }
  | { type: 'done'; hash: string }
  | { type: 'error'; kind: 'oom' | 'generic'; msg: string };

export type AnalyzerEventCallback = (event: AnalyzerEvent) => void;

interface IAnalyzeJob {
  hash: string;
  onEvent: AnalyzerEventCallback;
  onDone: () => void;
  onError: (err: Error) => void;
}

/** Python 管线项目目录（resources/ktvPyBase） */
const analyzerProjectDir = (): string => join(APP_PUBLIC_PATH, 'ktvPyBase');

/** 分析产物/模型根目录（userData/ktv） */
export const ktvCacheDir = (): string => APP_KTV_PATH;
export const ktvSongsCacheDir = (): string => join(APP_KTV_PATH, 'songs');
export const ktvModelsDir = (): string => join(APP_KTV_PATH, 'models');

/** .venv 内 python 可执行文件路径 */
const venvPythonPath = (): string => {
  const dir = analyzerProjectDir();
  return isWindows ? join(dir, '.venv', 'Scripts', 'python.exe') : join(dir, '.venv', 'bin', 'python');
};

export class AnalyzerClient {
  private child: ChildProcessByStdio<null, Readable, Readable> | null = null;
  private socket: Socket | null = null;
  private pendingJob: IAnalyzeJob | null = null;
  private buf = '';
  private started = false;
  /** 认证阶段的 resolve/reject（hello_ack 到达后触发） */
  private authResolve: (() => void) | null = null;
  private authReject: ((err: Error) => void) | null = null;

  /** 最近一次握手的 device（cuda/cpu/mps） */
  device: string | null = null;

  get isRunning(): boolean {
    return this.started && this.child !== null && this.socket !== null;
  }

  /**
   * 启动 server.py 并完成握手。幂等：已运行时直接返回。
   */
  async ensureStarted(): Promise<void> {
    if (this.isRunning) return;

    const python = venvPythonPath();
    if (!(await pathExist(python))) {
      throw new Error(`KTV analyzer venv not found: ${python}. Run "uv sync" in resources/ktvPyBase first.`);
    }

    const models = ktvModelsDir();
    const ffmpeg = join(HOME_BIN_PATH, getBinaryName('ffmpeg'));

    // 与上游一致：PATH 前置 ffmpeg 目录，便于 Python 侧调用 ffmpeg
    const ffmpegDir = ffmpeg.replace(/[\\/][^\\/]+$/, '');
    const existingPath = process.env.PATH ?? '';
    const pathEnv = existingPath ? `${ffmpegDir}${isWindows ? ';' : ':'}${existingPath}` : ffmpegDir;

    // ROCm torch 运行需要系统 ROCm 库（本机 /opt/rocm/lib）；
    // 追加到 LD_LIBRARY_PATH（保留已有值），避免 Python 侧 import torch 失败
    const rocmLib = '/opt/rocm/lib';
    const existingLd = process.env.LD_LIBRARY_PATH ?? '';
    const ldEnv =
      !isWindows && existingLd.includes(rocmLib)
        ? existingLd
        : existingLd
          ? `${rocmLib}${isWindows ? ';' : ':'}${existingLd}`
          : rocmLib;

    logger.debug(`[ktv] Spawning analyzer server: ${python}`);
    const child = spawn(python, [join(analyzerProjectDir(), 'server.py')], {
      cwd: analyzerProjectDir(),
      env: {
        ...process.env,
        PATH: pathEnv,
        LD_LIBRARY_PATH: ldEnv,
        TORCH_HOME: join(models, 'torch'),
        HF_HOME: join(models, 'huggingface'),
        FFMPEG_PATH: ffmpeg,
        PYTHONIOENCODING: 'utf-8',
        PYTHONWARNINGS: 'ignore',
        PYTORCH_ENABLE_MPS_FALLBACK: '1',
        PYTORCH_CUDA_ALLOC_CONF: 'expandable_segments:True',
        HF_HUB_DISABLE_SYMLINKS_WARNING: '1',
        NLTK_DATA: join(models, 'nltk_data'),
        NEMO_CACHE_DIR: join(models, 'nemo'),
        ONNX_ASR_CACHE_DIR: join(models, 'onnx_asr'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }) as ChildProcessByStdio<null, Readable, Readable>;

    this.child = child;
    this.started = true;

    const handshakePromise = this.readHandshake(child.stdout, child.stderr);

    child.on('error', (error) => {
      logger.error(`[ktv] Analyzer process error: ${(error as Error).message}`);
      this.handleProcessExit(-1);
    });
    child.on('close', (code) => {
      logger.debug(`[ktv] Analyzer process exited: ${code ?? 'unknown'}`);
      this.handleProcessExit(code ?? -1);
    });

    try {
      const handshake = await handshakePromise;
      this.device = handshake.device;
      await this.connectAndAuthenticate(handshake.port, handshake.token);
      logger.info(`[ktv] Analyzer handshake ok: device=${handshake.device ?? 'unknown'} port=${handshake.port}`);
    } catch (error) {
      this.handleProcessExit(-1);
      throw error;
    }
  }

  /**
   * 发送 analyze 命令，等待 done/error 事件后 resolve/reject。
   * 队列由上层 AnalysisQueue 管理，这里同一时刻只派发一个任务。
   */
  async analyze(params: IAnalyzeParams, onEvent?: AnalyzerEventCallback): Promise<void> {
    if (!this.isRunning) {
      await this.ensureStarted();
    }
    if (!this.socket || this.pendingJob) {
      throw new Error('Analyzer not ready or busy');
    }

    const payload = {
      type: 'analyze',
      hash: params.hash,
      audio_path: params.audioPath,
      cache_path: params.cachePath,
      model: params.model ?? 'small',
      separator: params.separator ?? 'karaoke',
      engine: params.engine ?? 'whisper',
      align_backend: params.alignBackend ?? 'whisperx',
      beam_size: params.beamSize ?? 8,
      batch_size: params.batchSize ?? 8,
      lyrics: params.lyricsPath ?? undefined,
      language: params.language ?? undefined,
      skip_transcription: params.skipTranscription ?? false,
      skip_separation: params.skipSeparation ?? false,
    };

    await new Promise<void>((resolve, reject) => {
      this.pendingJob = {
        hash: params.hash,
        onEvent: onEvent ?? (() => {}),
        onDone: resolve,
        onError: reject,
      };
      this.socket!.write(`${JSON.stringify(payload)}\n`, (err) => {
        if (err) {
          this.pendingJob = null;
          reject(err);
        }
      });
    });
  }

  /**
   * 优雅退出：发送 quit，等待子进程结束；超时后强制 kill。
   */
  async shutdown(): Promise<void> {
    if (!this.started) return;

    try {
      if (this.socket && !this.socket.destroyed) {
        this.socket.write(`${JSON.stringify({ type: 'quit' })}\n`);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          logger.warn('[ktv] Analyzer did not exit in time, killing');
          this.child?.kill();
          resolve();
        }, 5_000);
        this.child?.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    } catch (error) {
      logger.warn(`[ktv] Analyzer shutdown error: ${(error as Error).message}`);
    } finally {
      this.handleProcessExit(-1);
    }
  }

  /** 强制终止（取消分析时使用） */
  async kill(): Promise<void> {
    const child = this.child;
    this.handleProcessExit(-1);
    if (child?.pid) {
      await killPid([child.pid]);
    }
  }

  // ─── 内部实现 ───────────────────────────────────────────────────────

  private readHandshake(stdout: Readable, stderr: Readable): Promise<IAnalyzerHandshake> {
    return new Promise((resolve, reject) => {
      let stdoutBuf = '';
      let stderrTail = '';
      let resolved = false;
      const timer = setTimeout(() => {
        reject(new Error(`Analyzer handshake timeout; stderr: ${stderrTail.slice(-500) || 'empty'}`));
      }, HANDSHAKE_TIMEOUT_MS);

      stdout.on('data', (chunk: Buffer) => {
        stdoutBuf += chunk.toString();
        const newline = stdoutBuf.indexOf('\n');
        if (newline < 0) return;

        const line = stdoutBuf.slice(0, newline).trim();
        if (!line) return;

        try {
          const msg = JSON.parse(line) as Record<string, unknown>;
          if (msg.event === 'ready') {
            resolved = true;
            clearTimeout(timer);
            resolve({
              port: Number(msg.port),
              token: String(msg.token),
              device: typeof msg.device === 'string' ? msg.device : null,
            });
            // 剩余 stdout 继续按日志行处理（drain 只注册一次）
            const rest = stdoutBuf.slice(newline + 1);
            stdoutBuf = '';
            this.drainLog(stdout, rest);
          }
        } catch {
          // 非 JSON 的启动日志，忽略
        }
      });

      stderr.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString()).slice(-1_000);
      });

      stdout.on('error', (error) => {
        if (!resolved) {
          clearTimeout(timer);
          reject(error);
        }
      });
    });
  }

  /** 握手完成后的 stdout 日志行全部转 logger */
  private drainLog(stream: Readable, firstChunk: string): void {
    let buf = firstChunk;
    stream.on('data', (chunk: Buffer) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) logger.debug(`[ktv:py] ${trimmed}`);
      }
    });
  }

  private connectAndAuthenticate(port: number, token: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const socket = createConnection({ host: '127.0.0.1', port }, () => {
        socket.setNoDelay(true);
        socket.write(`${JSON.stringify({ type: 'hello', token })}\n`);
      });

      // 认证超时：hello_ack 到达前超时即失败
      const authTimer = setTimeout(() => {
        this.authReject = null;
        socket.destroy();
        reject(new Error('Analyzer handshake (auth) timeout'));
      }, HANDSHAKE_TIMEOUT_MS);

      this.authResolve = () => {
        clearTimeout(authTimer);
        resolve();
      };
      this.authReject = (err) => {
        clearTimeout(authTimer);
        reject(err);
      };

      socket.on('data', (chunk: Buffer) => {
        this.buf += chunk.toString();
        const lines = this.buf.split(/\r?\n/);
        this.buf = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const msg = JSON.parse(trimmed) as Record<string, unknown>;
            this.handleMessage(msg);
          } catch {
            logger.debug(`[ktv:raw] ${trimmed}`);
          }
        }
      });

      socket.on('error', (error) => {
        this.authReject?.(error);
      });

      this.socket = socket;
    });
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const type = msg.type;
    if (type === 'hello_ack') {
      this.authResolve?.();
      this.authResolve = null;
      this.authReject = null;
      return;
    }

    if (type === 'progress') {
      const pct = Number(msg.pct ?? 0);
      const text = String(msg.msg ?? '');
      this.pendingJob?.onEvent({ type: 'progress', pct, msg: text });
      return;
    }

    if (type === 'done') {
      const job = this.pendingJob;
      this.pendingJob = null;
      job?.onEvent({ type: 'done', hash: String(msg.hash ?? '') });
      job?.onDone();
      return;
    }

    if (type === 'error') {
      const job = this.pendingJob;
      this.pendingJob = null;
      job?.onError(new Error(String(msg.msg ?? 'Analyzer error')));
    }
  }

  private handleProcessExit(_code: number): void {
    this.started = false;
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
    this.child = null;
    const job = this.pendingJob;
    this.pendingJob = null;
    if (job) {
      job.onError(new Error('Analyzer process exited unexpectedly'));
    }
    this.authReject?.(new Error('Analyzer process exited during handshake'));
    this.authResolve = null;
    this.authReject = null;
  }
}
