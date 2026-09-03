/**
 * modelDownload.ts —— KTV 模型按需下载（方案 B）。
 *
 * 打包版不再内置大模型（见 electron-builder.yml `!resources/ktvPyBase/models/**`），
 * 首次分析前由这里下载到 userData：
 *
 *   audio_separator/（分离模型）：
 *     mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt + config
 *   huggingface/hub/…（whisper 转写 + 中文对齐模型，模型下载通道改造后新增）：
 *     models--Systran--faster-whisper-medium / models--jonatasgrosman--wav2vec2-…
 *
 * 下载通道优先级（不使用本地代理）：
 *   1. modelscope（国内可达，模型仓库同名）
 *   2. huggingface 国内镜像 hf-mirror.com（协议与 huggingface.co 完全兼容）
 *
 * 说明：hf-mirror.com 是 huggingface.co 的完整只读镜像，repo id、文件布局与官方
 * 一致；huggingface_hub 通过 HF_ENDPOINT 指向它即可无感使用（见 AnalyzerClient）。
 */

import type { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loggerService } from '@logger';
import { pathExist } from '@main/utils/file';
import { APP_KTV_PATH } from '@main/utils/path';
import { LOG_MODULE } from '@shared/config/logger';

const logger = loggerService.withContext(LOG_MODULE.KTV);

/** 目标模型目录（与 readiness 的 SEPARATOR_DST 一致） */
export const separatorModelDir = (): string => join(APP_KTV_PATH, 'models', 'audio_separator');

/** 分离模型文件名（与 resources/ktvPyBase/stems.py KARAOKE_MODEL 一致） */
export const SEPARATOR_MODEL = 'mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt';
export const SEPARATOR_CONFIG = 'mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956_config.yaml';

/** 分离模型源 URL（GitHub release；本仓库无 modelscope 同名仓库时保持直连） */
const SEPARATOR_MODEL_URL = `https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/${SEPARATOR_MODEL}`;
const SEPARATOR_CONFIG_URL =
  'https://raw.githubusercontent.com/TRvlvr/application_data/main/mdx_model_data/mdx_c_configs/config_mel_band_roformer_karaoke.yaml';

/** modelscope 模型 API 基址（与官方网页/下载 API 一致） */
const MODELSCOPE_API = 'https://modelscope.cn/api/v1/models';

/** huggingface 国内镜像 resolve 模板：{owner}/{repo}/resolve/main/{file} */
const HF_MIRROR_RESOLVE = (owner: string, repo: string, file: string): string =>
  `https://hf-mirror.com/${owner}/${repo}/resolve/main/${file}`;

/** .part 续传文件 */
const partFileOf = (dest: string): string => `${dest}.part`;

export interface IModelDownloadProgress {
  /** 当前文件名 */
  file: string;
  /** 已下载字节 */
  doneBytes: number;
  /** 总字节（未知时为 0） */
  totalBytes: number;
}

export type ModelDownloadProgressCb = (p: IModelDownloadProgress) => void;

const redirectTarget = (res: IncomingMessage): string | null => res.headers.location ?? null;

/** 对 url 解析出的路径做 HTTPS 直连下载；跟随 3xx、.part 断点续传、进度回调 */
const downloadHttps = async (
  url: string,
  dest: string,
  onProgress?: ModelDownloadProgressCb,
  maxRedirects = 10,
): Promise<void> => {
  const part = partFileOf(dest);
  const startedBytes = existsSync(part) ? (await stat(part)).size : 0;

  const doRequest = (currentUrl: string, redirectsLeft: number): Promise<void> =>
    new Promise((resolve, reject) => {
      const headers: Record<string, string> = {};
      if (startedBytes > 0) headers.Range = `bytes=${startedBytes}-`;

      const req = request(currentUrl, { headers, method: 'GET' }, async (res) => {
        const status = res.statusCode ?? 0;

        // 重定向
        if (status >= 300 && status < 400 && redirectsLeft > 0) {
          const loc = redirectTarget(res);
          res.resume();
          if (!loc) {
            reject(new Error(`Redirect without location: ${currentUrl}`));
            return;
          }
          const next = new URL(loc, currentUrl).toString();
          try {
            await doRequest(next, redirectsLeft - 1);
            resolve();
          } catch (e) {
            reject(e);
          }
          return;
        }

        if (status !== 200 && status !== 206) {
          res.resume();
          reject(new Error(`HTTP ${status} for ${currentUrl}`));
          return;
        }

        const totalBytes = Number(res.headers['content-length'] ?? 0) + (status === 206 ? startedBytes : 0);
        let received = status === 206 ? startedBytes : 0;

        const out = createWriteStream(part, { flags: status === 206 ? 'a' : 'w' });
        res.pipe(out);

        res.on('data', (chunk: Buffer) => {
          received += chunk.length;
          onProgress?.({
            file: dest,
            doneBytes: received,
            totalBytes: totalBytes || 0,
          });
        });

        out.on('finish', () => resolve());
        out.on('error', (err) => reject(err));
        res.on('error', (err) => {
          out.destroy();
          reject(err);
        });
      });

      req.on('error', (err) => reject(err));
      req.end();
    });

  await doRequest(url, maxRedirects);
  // 下载完成后 rename .part → 正式文件
  await rename(part, dest);
};

/** 幂等下载：目标已存在且非空 → true；否则下载（直连，无代理） */
const downloadFile = async (url: string, dest: string, onProgress?: ModelDownloadProgressCb): Promise<boolean> => {
  if (await pathExist(dest)) {
    const st = await stat(dest);
    if (st.size > 0) return true;
  }
  const part = partFileOf(dest);
  if (existsSync(part)) {
    try {
      await rm(part, { force: true });
    } catch {
      /* 忽略清理失败 */
    }
  }

  try {
    await downloadHttps(url, dest, onProgress);
    return true;
  } catch (error) {
    logger.warn(`[ktv] Download failed (${url}): ${(error as Error).message}`);
    return false;
  }
};

/** 计算文件 SHA256（用于 modelscope 文件校验/缓存命名） */
const sha256Of = (buf: Buffer): string => createHash('sha256').update(buf).digest('hex');

/** GET modelscope 文件列表（repo/files 接口），返回 {path, size} 数组；失败返回 [] */
const listModelscopeFiles = async (owner: string, repo: string): Promise<Array<{ path: string; size: number }>> => {
  try {
    const url = `${MODELSCOPE_API}/${owner}/${repo}/repo/files?Revision=master&Recursive=true`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return [];
    const json = (await res.json()) as { Data?: { Files?: Array<{ Path: string; Size: number }> } };
    return (json.Data?.Files ?? []).map((f) => ({ path: String(f.Path ?? ''), size: Number(f.Size ?? 0) }));
  } catch (error) {
    logger.warn(`[ktv] modelscope file list failed (${owner}/${repo}): ${(error as Error).message}`);
    return [];
  }
};

/** 单文件下载：modelscope 优先 → hf-mirror 兜底（同一路径写入） */
const downloadFileFromMirrors = async (
  owner: string,
  repo: string,
  file: string,
  dest: string,
  onProgress?: ModelDownloadProgressCb,
): Promise<boolean> => {
  // 1) modelscope 文件下载 API
  const msUrl = `${MODELSCOPE_API}/${owner}/${repo}/repo?Revision=master&FilePath=${encodeURIComponent(file)}`;
  if (await downloadFile(msUrl, dest, onProgress)) return true;
  logger.warn(`[ktv] modelscope download failed for ${owner}/${repo}:${file}, fallback to hf-mirror`);
  // 2) hf-mirror resolve（与 huggingface.co 文件布局一致）
  const mirrorUrl = HF_MIRROR_RESOLVE(owner, repo, file);
  return downloadFile(mirrorUrl, dest, onProgress);
};

/** HF hub 缓存根目录（userData/ktv/models/huggingface/hub） */
const hfHubRoot = (): string => join(APP_KTV_PATH, 'models', 'huggingface', 'hub');

/** HF 缓存 repo 目录：models--{owner}--{repo} */
const hfRepoDir = (owner: string, repo: string): string => join(hfHubRoot(), `models--${owner}--${repo}`);

/** HF 缓存是否命中（snapshots 下有真实模型文件） */
export const hasHfRepoCache = async (owner: string, repo: string, probeFile: string): Promise<boolean> => {
  const root = hfRepoDir(owner, repo);
  const snapshotDirs = await readdir(join(root, 'snapshots')).catch(() => [] as string[]);
  for (const rev of snapshotDirs) {
    if (await pathExist(join(root, 'snapshots', rev, probeFile))) return true;
  }
  return false;
};

/** 组装 huggingface_hub 缓存布局：把 files 里的本地源文件写入 repoDir 并建 refs/snapshots */
const buildHfCache = async (
  owner: string,
  repo: string,
  files: Array<{ name: string; src: string }>,
): Promise<void> => {
  const repoDir = hfRepoDir(owner, repo);
  // 本地缓存用固定 revision（40 位 hex，与 huggingface_hub 布局一致；本地命中不校验远端 hash）
  const revision = 'a'.repeat(40);
  const snapshotDir = join(repoDir, 'snapshots', revision);

  for (const { name, src } of files) {
    const data = await readFile(src);
    const blobName = sha256Of(data);
    const blobPath = join(repoDir, 'blobs', blobName);
    const filePath = join(snapshotDir, name);
    if (!existsSync(blobPath)) {
      await writeFile(blobPath, data);
    }
    if (!existsSync(filePath)) {
      // snapshots/<rev>/<name> → ../../blobs/<hash>（与 huggingface_hub 布局一致）
      await symlink(join('..', '..', 'blobs', blobName), filePath).catch(async () => {
        // 不支持 symlink（如 Windows 权限）→ 直接拷贝
        await writeFile(filePath, data);
      });
    }
  }
  // refs/main → revision
  await mkdir(join(repoDir, 'refs'), { recursive: true });
  await writeFile(join(repoDir, 'refs', 'main'), revision, 'utf8');
};

/**
 * whisper 转写模型（faster-whisper-medium）缓存下载。
 * HF 官方 repo：Systran/faster-whisper-medium（modelscope 同名仓库存在）。
 * 下载所需文件（faster-whisper 加载需要 config/model.bin/tokenizer/vocabulary）。
 */
export const ensureWhisperModelCache = async (onProgress?: ModelDownloadProgressCb): Promise<boolean> => {
  const owner = 'Systran';
  const repo = 'faster-whisper-medium';
  const repoDir = hfRepoDir(owner, repo);

  try {
    // 已命中缓存（model.bin 是核心大文件）→ 直接完成
    if (await hasHfRepoCache(owner, repo, 'model.bin')) {
      logger.info(`[ktv] Whisper medium cache hit: ${repoDir}`);
      return true;
    }

    // modelscope 文件清单（modelscope 与 HF 同名仓库文件一致）
    const wanted = ['config.json', 'model.bin', 'tokenizer.json', 'vocabulary.txt'];
    const listed = await listModelscopeFiles(owner, repo);
    const files =
      listed.length > 0 ? listed.filter((f) => wanted.includes(f.path)) : wanted.map((p) => ({ path: p, size: 0 }));
    if (files.length === 0) {
      logger.warn(`[ktv] No downloadable files for ${owner}/${repo}`);
      return false;
    }

    // 下载到临时目录（避免半成品污染 hub 布局）
    const staging = await mkdtemp(join(tmpdir(), 'ktv-whisper-'));
    const downloaded: Array<{ name: string; src: string }> = [];
    for (const f of files) {
      const dest = join(staging, f.path.replace(/[/\\]/g, '_'));
      const ok = await downloadFileFromMirrors(owner, repo, f.path, dest, onProgress);
      if (!ok) {
        logger.warn(`[ktv] Failed to download ${owner}/${repo}:${f.path}`);
        await rm(staging, { recursive: true, force: true }).catch(() => {});
        return false;
      }
      downloaded.push({ name: f.path, src: dest });
    }

    // 组装 HF hub 缓存布局
    await mkdir(join(repoDir, 'snapshots'), { recursive: true });
    await buildHfCache(owner, repo, downloaded);
    await rm(staging, { recursive: true, force: true }).catch(() => {});
    logger.info(`[ktv] Whisper medium cache ready: ${repoDir}`);
    return true;
  } catch (error) {
    logger.error(`[ktv] ensureWhisperModelCache failed: ${(error as Error).message}`);
    return false;
  }
};

/** 中文对齐模型（wav2vec2 xlsr zh）缓存下载。HF 官方 repo：jonatasgrosman/…（modelscope 同名仓库存在） */
export const ensureAlignModelCache = async (onProgress?: ModelDownloadProgressCb): Promise<boolean> => {
  const owner = 'jonatasgrosman';
  const repo = 'wav2vec2-large-xlsr-53-chinese-zh-cn';
  const repoDir = hfRepoDir(owner, repo);

  try {
    if (await hasHfRepoCache(owner, repo, 'pytorch_model.bin')) {
      logger.info(`[ktv] Align model cache hit: ${repoDir}`);
      return true;
    }

    // whisperx 对齐加载需要 pytorch_model.bin + config.json + preprocessor_config.json + vocab.json 等
    const wanted = ['config.json', 'preprocessor_config.json', 'pytorch_model.bin', 'vocab.json'];
    const listed = await listModelscopeFiles(owner, repo);
    const files =
      listed.length > 0 ? listed.filter((f) => wanted.includes(f.path)) : wanted.map((p) => ({ path: p, size: 0 }));
    if (files.length === 0) {
      logger.warn(`[ktv] No downloadable files for ${owner}/${repo}`);
      return false;
    }

    const staging = await mkdtemp(join(tmpdir(), 'ktv-align-'));
    const downloaded: Array<{ name: string; src: string }> = [];
    for (const f of files) {
      const dest = join(staging, f.path.replace(/[/\\]/g, '_'));
      const ok = await downloadFileFromMirrors(owner, repo, f.path, dest, onProgress);
      if (!ok) {
        await rm(staging, { recursive: true, force: true }).catch(() => {});
        return false;
      }
      downloaded.push({ name: f.path, src: dest });
    }

    await mkdir(join(repoDir, 'snapshots'), { recursive: true });
    await buildHfCache(owner, repo, downloaded);
    await rm(staging, { recursive: true, force: true }).catch(() => {});
    logger.info(`[ktv] Align model cache ready: ${repoDir}`);
    return true;
  } catch (error) {
    logger.error(`[ktv] ensureAlignModelCache failed: ${(error as Error).message}`);
    return false;
  }
};

/**
 * 下载/补齐分离模型（ckpt + config）到 userData/ktv/models/audio_separator。
 * 幂等：模型已就位直接返回 true。失败返回 false（readiness 会反映缺口）。
 */
export const downloadSeparatorModels = async (onProgress?: ModelDownloadProgressCb): Promise<boolean> => {
  try {
    const dir = separatorModelDir();
    await mkdir(dir, { recursive: true });

    const modelDest = join(dir, SEPARATOR_MODEL);
    const configDest = join(dir, SEPARATOR_CONFIG);

    const okModel = await downloadFile(SEPARATOR_MODEL_URL, modelDest, onProgress);
    const okConfig = await downloadFile(SEPARATOR_CONFIG_URL, configDest, onProgress);

    logger.info(`[ktv] Separator models ready: model=${okModel} config=${okConfig}`);
    return okModel && okConfig;
  } catch (error) {
    logger.error(`[ktv] downloadSeparatorModels failed: ${(error as Error).message}`);
    return false;
  }
};

export const ktvSeparatorModelPath = (): string => join(separatorModelDir(), SEPARATOR_MODEL);
export const ktvSeparatorConfigPath = (): string => join(separatorModelDir(), SEPARATOR_CONFIG);

/** whisper medium 的 HF 缓存路径（供 readiness / envInit 判定） */
export const whisperCacheDir = (): string => hfRepoDir('Systran', 'faster-whisper-medium');
/** 中文对齐模型的 HF 缓存路径 */
export const alignCacheDir = (): string => hfRepoDir('jonatasgrosman', 'wav2vec2-large-xlsr-53-chinese-zh-cn');
