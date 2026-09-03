/**
 * env.ts —— KTV Python 分析环境（userData 版，方案 B 核心）。
 *
 * 打包后 `resources/ktvPyBase` 位于 app.asar.unpacked（AppImage 下为只读临时
 * 解压区），无法在原地创建 .venv；因此把 ktvPyBase 源码副本放到 userData 再
 * 用 uv sync 创建虚拟环境：
 *
 *   userData/ktv/env/ktvPyBase/       ← resources/ktvPyBase 源码副本（排除 .venv/models/smoke-out）
 *   userData/ktv/env/ktvPyBase/.venv/ ← uv sync 创建的虚拟环境
 *
 * ensureKtvEnv(): 幂等快速检查（python 是否就绪），供 readiness/AnalyzerClient 使用。
 * setupKtvEnv():  完整初始化（复制源码 → uv python install → uv sync），耗时分钟级，
 *                  供"一键初始化"接口触发（POST /v1/ktv/env/init）。
 */

import { cp } from 'node:fs/promises';
import { join } from 'node:path';

import { loggerService } from '@logger';
import { appLocale } from '@main/services/AppLocale';
import { binaryService } from '@main/services/BinaryService';
import { pathExist } from '@main/utils/file';
import { APP_KTV_PATH, APP_PUBLIC_PATH, HOME_BIN_PATH } from '@main/utils/path';
import { getBinaryName } from '@main/utils/process';
import { execAsync } from '@main/utils/shell';
import { isWindows } from '@main/utils/systemInfo';
import { LOG_MODULE } from '@shared/config/logger';

const logger = loggerService.withContext(LOG_MODULE.KTV);

/** userData/ktv/env —— 分析环境根（含 ktvPyBase 源码副本 + .venv） */
export const ktvEnvDir = (): string => join(APP_KTV_PATH, 'env');

/** userData/ktv/env/ktvPyBase —— 源码副本（uv sync 的项目根） */
export const ktvEnvProjectDir = (): string => join(ktvEnvDir(), 'ktvPyBase');

/** .venv 内 python 可执行文件路径（userData 版） */
export const venvPythonPath = (): string => {
  const dir = ktvEnvProjectDir();
  return isWindows ? join(dir, '.venv', 'Scripts', 'python.exe') : join(dir, '.venv', 'bin', 'python');
};

/** 打包内 ktvPyBase 源码目录（只读，作为复制来源；开发/预置环境也可直接使用） */
export const bundledProjectDir = (): string => join(APP_PUBLIC_PATH, 'ktvPyBase');

/** 打包/预置目录中的 .venv python（开发机 resources/ktvPyBase/.venv 兜底） */
export const bundledVenvPythonPath = (): string => {
  const dir = bundledProjectDir();
  return isWindows ? join(dir, '.venv', 'Scripts', 'python.exe') : join(dir, '.venv', 'bin', 'python');
};

/** 复制源码时排除的目录/文件（大模型、venv、测试产物不入 env 副本） */
const EXCLUDE_NAMES = new Set(['.venv', 'models', 'smoke-out', '__pycache__', 'uv.lock', 'node_modules']);

const isExcluded = (src: string): boolean => {
  const parts = src.split(/[\\/]/);
  return parts.some((p) => EXCLUDE_NAMES.has(p));
};

/** 复制排除过滤器（fs.cp filter 签名：返回 false 跳过） */
const copyFilter = (src: string): boolean => !isExcluded(src);

/** 当前区域设置的 pypi 镜像（与 PythonService 一致） */
const registry = (): string =>
  appLocale.isCHS() ? 'https://mirrors.aliyun.com/pypi/simple' : 'https://pypi.org/simple';

/** uv 二进制路径（~/.zy/bin/uv，由 BinaryService 安装） */
const uvBinaryPath = (): string => join(HOME_BIN_PATH, getBinaryName('uv'));

/** python 是否就绪 */
export const isEnvReady = async (): Promise<boolean> => pathExist(venvPythonPath());

/**
 * 幂等环境检查：python 已就绪返回 true；否则返回 false（不触发耗时初始化）。
 * readiness 检查与 AnalyzerClient spawn 前置判断共用。
 */
export const ensureKtvEnv = async (): Promise<boolean> => isEnvReady();

/**
 * 完整初始化分析环境（分钟级，供"一键初始化"调用）：
 *  1. 确保 uv 二进制已安装（BinaryService 下载到 ~/.zy/bin）
 *  2. 复制 ktvPyBase 源码到 userData/ktv/env/ktvPyBase（幂等覆盖，排除大目录）
 *  3. uv python install 3.12（uv 管理解释器；已存在则秒跳）
 *  4. uv sync（按 pyproject.toml 安装依赖，含 CPU torch）
 *
 * @param onProgress 进度回调（可选，前端展示阶段）
 */
export const setupKtvEnv = async (onProgress?: (pct: number, msg: string) => void): Promise<boolean> => {
  const progress = (pct: number, msg: string): void => onProgress?.(pct, msg);

  try {
    // 0. 已就绪直接返回
    if (await isEnvReady()) {
      progress(100, 'ready');
      return true;
    }

    // 1. uv 二进制
    progress(5, 'uv binary');
    const uv = uvBinaryPath();
    if (!(await pathExist(uv))) {
      const installed = await binaryService.installBinary(['uv']);
      if (!installed.some((b) => b.exist)) {
        throw new Error('Failed to install uv binary');
      }
    }

    // 2. 源码副本（幂等覆盖；打包内源码每次更新都会同步过去）
    progress(15, 'copy sources');
    const projectDir = ktvEnvProjectDir();
    await cp(bundledProjectDir(), projectDir, { recursive: true, filter: copyFilter, force: true });

    // 3. 解释器（uv 自动下载 python-build-standalone；已有匹配则秒跳）
    progress(35, 'python interpreter');
    await execAsync(`"${uv}" python install 3.12`, { cwd: projectDir, windowsHide: true });

    // 4. uv sync（pyproject.toml [tool.uv] find-links 已指向阿里云 CPU torch）
    progress(45, 'uv sync');
    await execAsync(`"${uv}" sync --native-tls --default-index ${registry()}`, {
      cwd: projectDir,
      windowsHide: true,
      encoding: 'utf-8',
    });

    const ok = await isEnvReady();
    progress(100, ok ? 'ready' : 'failed');
    return ok;
  } catch (error) {
    logger.error(`[ktv] setup env failed: ${(error as Error).message}`);
    progress(100, 'failed');
    return false;
  }
};
