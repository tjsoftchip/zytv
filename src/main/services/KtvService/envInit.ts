/**
 * envInit.ts —— KTV 环境"一键初始化"编排（方案 B）。
 *
 * 把两步耗时初始化串成单任务，供 POST /v1/ktv/env/init 触发、
 * GET /v1/ktv/env/status 轮询：
 *
 *   stage 1 env    setupKtvEnv（uv 二进制 → 复制源码 → python install → uv sync）
 *   stage 2 models downloadSeparatorModels（ckpt ~913MB + config → userData/ktv/models）
 *
 * 模块级单例状态；重复触发时返回当前任务状态（不并发执行）。
 */

import { loggerService } from '@logger';
import { pathExist } from '@main/utils/file';
import { LOG_MODULE } from '@shared/config/logger';

import { isEnvReady, setupKtvEnv } from './env';
import {
  downloadSeparatorModels,
  ensureAlignModelCache,
  ensureWhisperModelCache,
  ktvSeparatorConfigPath,
  ktvSeparatorModelPath,
} from './modelDownload';

const logger = loggerService.withContext(LOG_MODULE.KTV);

export type KtvInitStage = 'idle' | 'env' | 'models' | 'done' | 'error';

export interface IKtvInitStatus {
  /** 初始化任务是否运行中 */
  running: boolean;
  /** 当前阶段 */
  stage: KtvInitStage;
  /** 阶段内进度 0-100 */
  pct: number;
  /** 阶段描述（前端展示） */
  msg: string;
  /** 最近一次失败原因 */
  error: string | null;
}

interface IKtvInitTask {
  running: boolean;
  stage: KtvInitStage;
  pct: number;
  msg: string;
  error: string | null;
}

const task: IKtvInitTask = {
  running: false,
  stage: 'idle',
  pct: 0,
  msg: '',
  error: null,
};

/** 幂等就绪判断：env 就绪 + 分离模型就位 */
export const isKtvEnvReady = async (): Promise<boolean> => {
  const [env, model] = await Promise.all([
    isEnvReady(),
    pathExist(ktvSeparatorModelPath()).then((ok) => ok && pathExist(ktvSeparatorConfigPath())),
  ]);
  return env && model;
};

/** 当前初始化状态快照 */
export const getKtvInitStatus = (): IKtvInitStatus => ({
  running: task.running,
  stage: task.stage,
  pct: task.pct,
  msg: task.msg,
  error: task.error,
});

/** env 阶段进度映射（setupKtvEnv 的 0-100 → 全局 0-45） */
const envStageProgress = (pct: number): void => {
  task.pct = Math.round(pct * 0.45);
};

/** models 阶段进度映射（分离模型下载 pct → 全局 45-75） */
const MODEL_WEIGHT = {
  [ktvSeparatorModelPath()]: 0.98,
  [ktvSeparatorConfigPath()]: 0.02,
};

const modelsStageProgress = (file: string, doneBytes: number, totalBytes: number): void => {
  const weight = MODEL_WEIGHT[file] ?? 0;
  const filePct = totalBytes > 0 ? Math.min(100, Math.round((doneBytes / totalBytes) * 100)) : 50;
  task.pct = Math.min(75, Math.round(45 + weight * filePct * 0.3));
};

/** whisper/对齐模型下载进度映射（→ 全局 75-100；按模型大小粗分） */
const whisperStageProgress = (file: string, doneBytes: number, totalBytes: number): void => {
  const base = file.includes('wav2vec2') ? 92 : 75;
  const span = file.includes('wav2vec2') ? 8 : 17;
  const filePct = totalBytes > 0 ? Math.min(100, Math.round((doneBytes / totalBytes) * 100)) : 50;
  task.pct = Math.min(100, Math.round(base + span * (filePct / 100)));
};

/**
 * 启动"一键初始化"（幂等：运行中/已就绪时不重复执行）。
 * @returns 触发后立即返回当前任务状态（是否新启动见返回的 running/stage）
 */
export const startKtvEnvInit = async (): Promise<IKtvInitStatus> => {
  // 已就绪：直接完成（不重建环境/重复下载）
  if (!task.running && (await isKtvEnvReady())) {
    task.stage = 'done';
    task.pct = 100;
    task.msg = 'ready';
    task.error = null;
    return getKtvInitStatus();
  }
  // 运行中：返回当前进度
  if (task.running) {
    return getKtvInitStatus();
  }

  task.running = true;
  task.error = null;
  logger.info('[ktv] Env init started');

  try {
    // stage 1: env（uv sync 建 venv）
    if (!(await isEnvReady())) {
      task.stage = 'env';
      task.msg = 'env';
      const ok = await setupKtvEnv((pct, _msg) => envStageProgress(pct));
      if (!ok) throw new Error('Environment setup failed (uv sync). Check network and retry.');
    }

    // stage 2: 分离模型
    task.stage = 'models';
    task.msg = 'models';
    task.pct = 45;
    const modelOk = await downloadSeparatorModels((p) => modelsStageProgress(p.file, p.doneBytes, p.totalBytes));
    if (!modelOk) throw new Error('Separator model download failed. Check network and retry.');

    // stage 3: whisper medium + 中文对齐模型（下载通道：modelscope 优先 → hf-mirror 兜底；
    // 已就位直接跳过；下载到 huggingface hub 缓存布局，Python 侧可离线命中）
    const whisperOk = await ensureWhisperModelCache((p) => whisperStageProgress(p.file, p.doneBytes, p.totalBytes));
    if (!whisperOk) {
      throw new Error('Whisper medium model download failed. Check network (modelscope/hf-mirror) and retry.');
    }
    const alignOk = await ensureAlignModelCache((p) => whisperStageProgress(p.file, p.doneBytes, p.totalBytes));
    if (!alignOk) {
      throw new Error('Chinese align model download failed. Check network (modelscope/hf-mirror) and retry.');
    }

    task.stage = 'done';
    task.pct = 100;
    task.msg = 'done';
    logger.info('[ktv] Env init done');
    return getKtvInitStatus();
  } catch (error) {
    task.stage = 'error';
    task.error = (error as Error).message;
    logger.error(`[ktv] Env init failed: ${task.error}`);
    return getKtvInitStatus();
  } finally {
    task.running = false;
  }
};
