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
import { APP_KTV_PATH, HOME_BIN_PATH } from '@main/utils/path';
import { getBinaryName, killPid } from '@main/utils/process';
import { isWindows } from '@main/utils/systemInfo';
import { LOG_MODULE } from '@shared/config/logger';

import {
  bundledProjectDir,
  bundledVenvPythonPath,
  ktvEnvProjectDir,
  setupKtvEnv,
  venvPythonPath as userDataVenvPythonPath,
} from './env';
import { ktvSongsDir } from './ktvPath';
import { hasHfRepoCache } from './modelDownload';

const logger = loggerService.withContext(LOG_MODULE.KTV);

/** 握手超时（毫秒） */
const HANDSHAKE_TIMEOUT_MS = 30_000;

/**
 * huggingface_hub 下载端点（HF 国内镜像 hf-mirror.com）。
 * 模型预下载（modelscope 优先）失败的兜底通道；替代原"本地代理"方案。
 * 直连 huggingface.co 在部分网络不可达，镜像站协议完全兼容 huggingface_hub。
 */
const HF_MIRROR_ENDPOINT = 'https://hf-mirror.com';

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

/**
 * 产物/歌词目录：默认 <userData>/ktv/songs；设置中自定义后跟随（见 KtvService/ktvPath.ts）。
 * 注意 ktvCacheDir（=APP_KTV_PATH 的 ktv 根）与模型/venv 目录保持默认位置，
 * 避免已下载模型与构建好的 Python 环境因目录迁移而失效。
 */
export const ktvSongsCacheDir = (): string => ktvSongsDir();
export const ktvCacheDir = (): string => APP_KTV_PATH;
export const ktvModelsDir = (): string => join(APP_KTV_PATH, 'models');

/**
 * 解析实际可用的分析器环境：
 *  1. userData 自动构建环境（userData/ktv/env/ktvPyBase/.venv，方案 B 主路径）
 *  2. 打包/预置目录 .venv（开发机 resources/ktvPyBase/.venv 兜底）
 * 两者皆缺返回 null（由 ensureStarted 触发自动构建）。
 */
const resolvePython = async (): Promise<{ python: string; projectDir: string } | null> => {
  if (await pathExist(userDataVenvPythonPath())) {
    return { python: userDataVenvPythonPath(), projectDir: ktvEnvProjectDir() };
  }
  if (await pathExist(bundledVenvPythonPath())) {
    return { python: bundledVenvPythonPath(), projectDir: bundledProjectDir() };
  }
  return null;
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
   * venv 缺失时自动构建 userData 环境（setupKtvEnv），避免打包版开箱不可用。
   */
  async ensureStarted(): Promise<void> {
    if (this.isRunning) return;

    // 解析 python 环境：userData 优先 → bundled（开发/预置）兜底；缺失则自动创建
    let env = await resolvePython();
    if (!env) {
      logger.info('[ktv] Analyzer venv missing, auto-building userData env...');
      const ok = await setupKtvEnv();
      if (!ok) {
        throw new Error('KTV analyzer venv is missing and auto-setup failed. Check network and click init again.');
      }
      env = await resolvePython();
    }
    if (!env) {
      throw new Error('KTV analyzer venv is missing after auto-setup.');
    }
    const { python, projectDir } = env;

    const models = ktvModelsDir();
    const ffmpeg = join(HOME_BIN_PATH, getBinaryName('ffmpeg'));

    // BinaryService 可能尚未安装 ffmpeg：回退到 PATH 中的系统 ffmpeg
    // （Python 侧 stems.py 用 `FFMPEG_PATH or 'ffmpeg'` 兜底）
    const ffmpegExists = await pathExist(ffmpeg);
    const ffmpegPath = ffmpegExists ? ffmpeg : 'ffmpeg';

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

    logger.debug(`[ktv] Spawning analyzer server: ${python} (cwd=${projectDir})`);

    // whisper/对齐模型缓存是否已就位：就位时禁止联网探测（避免 whisperx 对
    // huggingface.co 重试拖死分析）；缺失时（如切换模型后首次分析）保持联网，
    // 允许 Python 侧按需下载 medium 模型到 HF_HOME。
    // 判定用"真实模型文件存在"（snapshots 下有 model.bin/pytorch_model.bin），
    // 兼容 huggingface_hub 自动下载与 modelscope 预下载两种缓存布局；半成品目录不算就位。
    const whisperCached = await hasHfRepoCache('Systran', 'faster-whisper-medium', 'model.bin');
    const alignCached = await hasHfRepoCache(
      'jonatasgrosman',
      'wav2vec2-large-xlsr-53-chinese-zh-cn',
      'pytorch_model.bin',
    );

    // 模型缺失需要联网下载时，设置 huggingface_hub 的 HF_ENDPOINT 指向国内镜像
    // (hf-mirror.com，与 huggingface.co 协议完全兼容)。直连 huggingface.co 在部分
    // 网络不可达（超时/重置），镜像站避免 Python 侧下载卡死、readiness 提示长驻。
    // 不使用本地代理。
    const hfEndpointEnv: Record<string, string> = {};
    if (!(whisperCached && alignCached)) {
      hfEndpointEnv.HF_ENDPOINT = HF_MIRROR_ENDPOINT;
    }

    const child = spawn(python, [join(projectDir, 'server.py')], {
      cwd: projectDir,
      env: {
        ...process.env,
        PATH: pathEnv,
        LD_LIBRARY_PATH: ldEnv,
        TORCH_HOME: join(models, 'torch'),
        HF_HOME: join(models, 'huggingface'),
        ...(whisperCached && alignCached ? { HF_HUB_OFFLINE: '1' } : {}),
        ...hfEndpointEnv,
        HF_HUB_DISABLE_XET: '1',
        FFMPEG_PATH: ffmpegPath,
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
      model: params.model ?? 'medium',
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
