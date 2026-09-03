/**
 * ktvPath —— KTV 产物/歌词保存目录的配置桥。
 *
 * 分析产物（vocals/instrumental/transcript 等变体 mp3/json）与用户下载的
 * 歌词（{hash}.lyrics.json）默认保存在 <userData>/ktv/songs；
 * 用户可在设置中自定义该目录（例如换到大容量磁盘）。
 *
 * 实现要点：
 *  - 持久化：跟随 ConfigManager 的 electron-store（key: ktvSongsDir，见 IStore）。
 *  - 生效：AnalyzerClient.ktvSongsCacheDir()/Fastify 路由经本模块读取，
 *    保存设置后立即生效（无需重启），后续扫描/分析/变调产物落新目录。
 *  - 模型与 venv（models/env）不随自定义目录迁移，仍在默认 userData/ktv 下，
 *    避免触发已下载模型/环境的重复安装。
 */
import { join } from 'node:path';

import { configManager, IStore } from '@main/services/ConfigManager';
import { APP_KTV_PATH } from '@main/utils/path';

/** 默认产物/歌词目录：<userData>/ktv/songs */
export const ktvSongsDirDefault = (): string => join(APP_KTV_PATH, 'songs');

/** 生效的产物/歌词目录：自定义（若有）否则默认 */
export const ktvSongsDir = (): string => {
  const custom = configManager.get<string>(IStore.KTV_SONGS_DIR, '');
  const trimmed = (custom ?? '').trim();
  return trimmed || ktvSongsDirDefault();
};

/** 当前是否使用了自定义目录 */
export const hasCustomKtvSongsDir = (): boolean => {
  const custom = configManager.get<string>(IStore.KTV_SONGS_DIR, '');
  return (custom ?? '').trim().length > 0;
};

/**
 * 设置自定义产物/歌词目录（空字符串 = 恢复默认）。
 * 仅持久化配置；目录不存在时调用方负责 ensureDir。
 */
export const setKtvSongsDir = (dir: string): void => {
  configManager.set(IStore.KTV_SONGS_DIR, (dir ?? '').trim());
};
