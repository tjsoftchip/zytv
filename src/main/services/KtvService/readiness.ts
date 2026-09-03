/**
 * KTV 运行环境检查（首次使用引导）。
 *
 * 桌面 + Server 首次使用 KTV 分析前，检查 Python venv / ffmpeg /
 * 分离模型 / whisper 模型缓存是否就绪（方案 B：模型不随包分发，
 * 缺口按需下载到 userData/ktv/models；venv 自动构建在 userData/ktv/env）。
 */

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { loggerService } from '@logger';
import { pathExist } from '@main/utils/file';
import { APP_KTV_PATH, APP_PUBLIC_PATH, HOME_BIN_PATH } from '@main/utils/path';
import { getBinaryName } from '@main/utils/process';
import { isWindows } from '@main/utils/systemInfo';
import { LOG_MODULE } from '@shared/config/logger';

import { isEnvReady as isUserDataEnvReady } from './env';

const logger = loggerService.withContext(LOG_MODULE.KTV);

/** Python 管线项目目录（resources/ktvPyBase，开发/预置环境） */
const analyzerProjectDir = (): string => join(APP_PUBLIC_PATH, 'ktvPyBase');

/** userData/ktv/models —— AnalyzerClient spawn 时 TORCH_HOME/HF_HOME 的上级 */
const ktvModelsDir = (): string => join(APP_KTV_PATH, 'models');

/** 打包/预置目录中的 venv python（开发环境 resources/ktvPyBase/.venv 仍可用） */
const bundledVenvPythonPath = (): string => {
  const dir = analyzerProjectDir();
  return isWindows ? join(dir, '.venv', 'Scripts', 'python.exe') : join(dir, '.venv', 'bin', 'python');
};

/** karaoke 分离模型文件名（与 resources/ktvPyBase/models/audio_separator 预置一致） */
const SEPARATOR_MODEL = 'mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt';
const SEPARATOR_CONFIG = 'mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956_config.yaml';

/** whisper 模型（faster-whisper medium，默认转录模型）HF hub 缓存目录名 */
const WHISPER_HUB_REPO = 'models--Systran--faster-whisper-medium';
/** 中文对齐模型（wav2vec2 xlsr zh）HF hub 缓存目录名 */
const ALIGN_HUB_REPO = 'models--jonatasgrosman--wav2vec2-large-xlsr-53-chinese-zh-cn';

export type KtvCheckKey = 'venv' | 'ffmpeg' | 'separator' | 'whisper';

export interface IKtvCheck {
  key: KtvCheckKey;
  /** 检查是否通过 */
  ok: boolean;
  /** 缺失时的本地化 key（渲染层 t()） */
  hintKey: string;
  /**
   * 缺口是否可通过"一键初始化"自动修复（true = 可下载/可自动构建，
   * 前端显示"初始化"按钮；false = 需用户手动处理，如安装系统 ffmpeg）。
   */
  fixable: boolean;
}

export interface IKtvReadiness {
  /** 全部就绪 */
  ready: boolean;
  /** 模型目录是否已初始化到 userData */
  modelsReady: boolean;
  checks: IKtvCheck[];
}

const SEPARATOR_SRC = (): string => join(analyzerProjectDir(), 'models', 'audio_separator');
const SEPARATOR_DST = (): string => join(ktvModelsDir(), 'audio_separator');

/** 内置资源是否携带分离模型（打包后决定能否自动初始化） */
const hasBundledSeparator = async (): Promise<boolean> => {
  const [ckpt, yaml] = await Promise.all([
    pathExist(join(SEPARATOR_SRC(), SEPARATOR_MODEL)),
    pathExist(join(SEPARATOR_SRC(), SEPARATOR_CONFIG)),
  ]);
  return ckpt && yaml;
};

/** userData 目标模型是否已就位 */
const hasRuntimeSeparator = async (): Promise<boolean> => {
  const [ckpt, yaml] = await Promise.all([
    pathExist(join(SEPARATOR_DST(), SEPARATOR_MODEL)),
    pathExist(join(SEPARATOR_DST(), SEPARATOR_CONFIG)),
  ]);
  return ckpt && yaml;
};

/**
 * 探测 HF hub 缓存 repo 是否就位（whisper medium / 对齐模型）。
 * 判定标准：snapshots 下存在真实模型文件（whisper=model.bin、align=pytorch_model.bin），
 * 兼容两种布局：
 *   1) huggingface_hub 自动下载：snapshots/<rev>/<file>（软链到 blobs）
 *   2) TS 侧 modelscope 预下载（ensureWhisperModelCache）：snapshots/<rev>/<file> 实体文件
 * 仅目录存在但无真实文件（下载中断残留）不算就绪。
 */
const hasHubRepoModel = async (repoName: string, probeFile: string): Promise<boolean> => {
  const hubRoot = join(ktvModelsDir(), 'huggingface', 'hub');
  const snapshotsDir = join(hubRoot, repoName, 'snapshots');
  const revisions = await readdir(snapshotsDir).catch(() => [] as string[]);
  for (const rev of revisions) {
    if (await pathExist(join(snapshotsDir, rev, probeFile))) return true;
  }
  return false;
};

/** whisper 模型缓存是否可命中（medium + 中文对齐模型都就位） */
const hasWhisperCache = async (): Promise<boolean> => {
  const [whisper, align] = await Promise.all([
    hasHubRepoModel(WHISPER_HUB_REPO, 'model.bin'),
    hasHubRepoModel(ALIGN_HUB_REPO, 'pytorch_model.bin'),
  ]);
  return whisper && align;
};

/**
 * 把内置分离模型初始化到 userData/ktv/models/audio_separator。
 * 幂等：目标已就位直接返回 true；内置资源缺失返回 false。
 */
export const ensureKtvModels = async (): Promise<boolean> => {
  if (await hasRuntimeSeparator()) return true;
  if (!(await hasBundledSeparator())) {
    logger.warn('[ktv] Bundled separator model missing, cannot auto-init');
    return false;
  }

  try {
    const { copyFile, link, mkdir } = await import('node:fs/promises');
    await mkdir(SEPARATOR_DST(), { recursive: true });
    const dstModel = join(SEPARATOR_DST(), SEPARATOR_MODEL);
    const dstConfig = join(SEPARATOR_DST(), SEPARATOR_CONFIG);
    // 优先硬链接（同分区零拷贝、省磁盘），跨分区/文件系统失败再回退复制
    for (const [src, dst] of [
      [join(SEPARATOR_SRC(), SEPARATOR_MODEL), dstModel],
      [join(SEPARATOR_SRC(), SEPARATOR_CONFIG), dstConfig],
    ]) {
      try {
        await link(src, dst);
      } catch {
        await copyFile(src, dst);
      }
    }
    logger.info(`[ktv] Separator model initialized to ${SEPARATOR_DST()}`);
    return true;
  } catch (error) {
    logger.warn(`[ktv] Failed to init separator model: ${(error as Error).message}`);
    return false;
  }
};

/** 运行环境检查快照（供 GET /v1/ktv/readiness 轮询） */
export const getKtvReadiness = async (): Promise<IKtvReadiness> => {
  // venv：优先 userData 自动构建环境，其次打包/预置目录中的 .venv（开发或预置场景）
  const venv = (await isUserDataEnvReady()) || (await pathExist(bundledVenvPythonPath()));
  const [modelsReady, whisper, ffmpeg] = await Promise.all([
    hasRuntimeSeparator(),
    hasWhisperCache(),
    // ffmpeg：优先 HOME_BIN_PATH（BinaryService），其次 PATH 中系统 ffmpeg
    pathExist(join(HOME_BIN_PATH, getBinaryName('ffmpeg'))),
  ]);

  // PATH 回退检测：HOME_BIN_PATH 没有时看系统 ffmpeg 是否可执行
  let ffmpegOk = ffmpeg;
  if (!ffmpeg) {
    try {
      const { execFileSync } = await import('node:child_process');
      execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
      ffmpegOk = true;
    } catch {
      ffmpegOk = false;
    }
  }

  const checks: IKtvCheck[] = [
    {
      key: 'venv',
      ok: venv,
      hintKey: 'pages.ktv.hintVenv',
      fixable: true,
    },
    {
      key: 'ffmpeg',
      ok: ffmpegOk,
      hintKey: 'pages.ktv.hintFfmpeg',
      // 二进制依赖走"设置 → 安装"流程，非 KTV 一键初始化范围
      fixable: false,
    },
    {
      key: 'separator',
      ok: modelsReady,
      hintKey: 'pages.ktv.hintSeparator',
      fixable: true,
    },
    {
      key: 'whisper',
      ok: whisper,
      hintKey: 'pages.ktv.hintWhisper',
      // whisper/对齐模型缺口可经"一键初始化"自动补齐：
      // 下载通道 modelscope 优先 → hf-mirror 兜底（见 modelDownload.ensureWhisperModelCache）
      fixable: true,
    },
  ];

  return {
    ready: checks.every((c) => c.ok),
    modelsReady,
    checks,
  };
};
