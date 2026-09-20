/**
 * VoiceService —— TV 语音遥控（whisper.cpp 本地转写）。
 *
 * 组件：
 * 1. whisper.cpp 主程序（预编译单文件二进制，按平台从 GitHub release 下载，
 *    落 HOME_BIN_PATH，与 BinaryService 同目录同权限模式）
 * 2. ggml-base 多语言模型（~150MB，走 modelscope 优先 + hf-mirror 兜底，
 *    与 KtvService/modelDownload 相同双通道）
 * 3. 转写：渲染层经 getUserMedia 录 16k 单声道 wav → IPC 传入 →
 *    spawn whisper（-m model -f wav -l auto -otxt）→ 读 stdout 解析文本
 *
 * RK3399 等弱设备实测 base 模型可能偏慢（>5s），可切 tiny 模型（见 WHISPER_MODELS）。
 */

import type { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { loggerService } from '@logger';
import { pathExist } from '@main/utils/file';
import { HOME_BIN_PATH } from '@main/utils/path';
import { chmodBinary, getBinaryName } from '@main/utils/process';
import { LOG_MODULE } from '@shared/config/logger';

const logger = loggerService.withContext(LOG_MODULE.APP_SERVICE);

/** whisper.cpp release（预编译单文件；平台名按 process.platform/arch 映射） */
const WHISPER_RELEASE_BASE = 'https://github.com/ggml-org/whisper.cpp/releases/download';

/** 模型双通道（与 modelDownload 一致：modelscope 优先，hf-mirror 兜底） */
const MODELSCOPE_API = 'https://modelscope.cn/api/v1/models';
const HF_MIRROR_RESOLVE = (file: string): string =>
  `https://hf-mirror.com/ggml-org/whisper.cpp/resolve/main/models/${file}`;

export interface IWhisperModelInfo {
  name: string;
  file: string;
  sizeMB: number;
}

/** 可选模型（base 起步保证中文可用；弱设备切 tiny） */
export const WHISPER_MODELS: Record<'tiny' | 'base', IWhisperModelInfo> = {
  tiny: { name: 'tiny', file: 'ggml-tiny.bin', sizeMB: 78 },
  base: { name: 'base', file: 'ggml-base.bin', sizeMB: 148 },
};

const voiceDir = (): string => join(HOME_BIN_PATH, 'voice');
const whisperBinaryPath = (): string => join(HOME_BIN_PATH, getBinaryName('whisper-cli'));
const modelPath = (name: string): string => join(voiceDir(), `${name}.bin`);

/** whisper.cpp 平台资产名（release v1.7.x 预编译包命名） */
const platformAsset = (): { asset: string; inner: string } => {
  switch (`${process.platform}-${process.arch}`) {
    case 'linux-x64':
      return { asset: 'whisper-bin-x64.tar.gz', inner: 'whisper-cli' };
    case 'linux-arm64':
      return { asset: 'whisper-bin-arm64.tar.gz', inner: 'whisper-cli' };
    case 'darwin-arm64':
      return { asset: 'whisper-macOS-arm64.tar.gz', inner: 'whisper-cli' };
    case 'darwin-x64':
      return { asset: 'whisper-macOS-x64.tar.gz', inner: 'whisper-cli' };
    case 'win32-x64':
      return { asset: 'whisper-bin-x64.zip', inner: 'whisper-cli.exe' };
    default:
      return { asset: 'whisper-bin-x64.tar.gz', inner: 'whisper-cli' };
  }
};

/** 通用 HTTP 下载（跟 redirect、写 .part 后 rename，与 modelDownload 模式一致） */
const downloadToFile = async (url: string, dest: string, onProgress?: (pct: number) => void): Promise<void> => {
  const follow = async (u: string, depth: number): Promise<void> => {
    if (depth > 5) throw new Error('too many redirects');
    const res = await fetch(u, { redirect: 'manual' });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      res.body?.cancel();
      return follow(new URL(res.headers.get('location')!, u).toString(), depth + 1);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length') || 0);
    const dest_ = createWriteStream(`${dest}.part`);
    let received = 0;
    const reader = res.body!.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (!dest_.write(value)) {
        await new Promise<void>((resolve) => dest_.once('drain', () => resolve()));
      }
      if (total && onProgress) onProgress(Math.round((received / total) * 100));
    }
    await new Promise<void>((resolve) => dest_.end(() => resolve()));
    await rename(`${dest}.part`, dest);
  };
  await follow(url, 0);
};

export class VoiceService {
  /** whisper 二进制与模型是否就绪（首次调用触发按需下载） */
  public async ensureReady(
    model: keyof typeof WHISPER_MODELS = 'base',
    onProgress?: (pct: number) => void,
  ): Promise<boolean> {
    try {
      await mkdir(voiceDir(), { recursive: true });

      // 1. whisper 二进制
      if (!(await pathExist(whisperBinaryPath()))) {
        const { asset } = platformAsset();
        const archive = join(voiceDir(), asset);
        logger.info(`Voice: downloading whisper binary ${asset}`);
        await downloadToFile(`${WHISPER_RELEASE_BASE}/v1.7.6/${asset}`, archive, onProgress);
        // 解包（tar.gz / zip）
        if (asset.endsWith('.tar.gz')) {
          await new Promise<void>((resolve, reject) => {
            const p = spawn('tar', ['-xzf', archive, '-C', voiceDir()]);
            p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`tar exit ${code}`))));
            p.on('error', reject);
          });
        } else {
          // Windows zip：解到临时目录后拷贝 whisper-cli.exe
          const dest = join(voiceDir(), 'zip-extract');
          await new Promise<void>((resolve, reject) => {
            const p = spawn('powershell', ['-NoProfile', '-Command', `Expand-Archive -Force '${archive}' '${dest}'`]);
            p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`unzip exit ${code}`))));
            p.on('error', reject);
          });
          const { copyFile } = await import('node:fs/promises');
          const { platformAsset: pa } = { platformAsset };
          await copyFile(join(dest, pa().inner), whisperBinaryPath());
          await rm(dest, { recursive: true, force: true });
        }
        await rm(archive, { force: true });
        if (process.platform !== 'win32') await chmodBinary(whisperBinaryPath(), 0o755);
      }

      // 2. ggml 模型（modelscope 优先 → hf-mirror 兜底）
      const info = WHISPER_MODELS[model];
      if (!(await pathExist(modelPath(info.name)))) {
        logger.info(`Voice: downloading model ${info.file} (~${info.sizeMB}MB)`);
        const scopeUrl = `${MODELSCOPE_API}/ggml-org/whisper.cpp/repo?Revision=master&FilePath=models/${info.file}`;
        try {
          await downloadToFile(scopeUrl, modelPath(info.name), onProgress);
        } catch {
          logger.warn('Voice: modelscope failed, fallback to hf-mirror');
          await downloadToFile(HF_MIRROR_RESOLVE(info.file), modelPath(info.name), onProgress);
        }
      }
      return true;
    } catch (error) {
      logger.error(`Voice ensureReady failed: ${(error as Error).message}`);
      return false;
    }
  }

  /** 转写 16k 单声道 wav（渲染层 MediaRecorder/手动 PCM 打包），返回识别文本 */
  public async transcribe(wavBuffer: Buffer, model: keyof typeof WHISPER_MODELS = 'base'): Promise<string> {
    if (!(await pathExist(whisperBinaryPath())) || !(await pathExist(modelPath(model)))) {
      throw new Error('voice: whisper not ready');
    }
    const wavPath = join(voiceDir(), `input-${Date.now()}.wav`);
    await mkdir(voiceDir(), { recursive: true });
    await writeFile(wavPath, wavBuffer);

    try {
      const text = await new Promise<string>((resolve, reject) => {
        // -nt 不带时间戳，纯文本输出便于解析
        const p = spawn(whisperBinaryPath(), ['-m', modelPath(model), '-f', wavPath, '-l', 'auto', '-nt', '-otxt']);
        let stdout = '';
        let stderr = '';
        p.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
        p.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
        const timer = setTimeout(() => {
          p.kill();
          reject(new Error('voice: transcribe timeout'));
        }, 30_000);
        p.on('exit', (code) => {
          clearTimeout(timer);
          if (code === 0) resolve(stdout.trim());
          else reject(new Error(`whisper exit ${code}: ${stderr.slice(-200)}`));
        });
        p.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });
      logger.info(`Voice transcribed: ${text.slice(0, 60)}`);
      return text;
    } finally {
      await rm(wavPath, { force: true });
    }
  }

  /** 状态查询（设置页展示二进制/模型就绪情况） */
  public async status(): Promise<{ binaryReady: boolean; modelReady: boolean; model: string }> {
    const model = 'base';
    return {
      binaryReady: await pathExist(whisperBinaryPath()),
      modelReady: await pathExist(modelPath(model)),
      model,
    };
  }
}

export const voiceService = new VoiceService();
