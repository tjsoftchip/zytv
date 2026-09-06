import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { loggerService } from '@logger';
import { pathExist } from '@main/utils/file';
import { HOME_BIN_PATH } from '@main/utils/path';
import { getBinaryName } from '@main/utils/process';
import { getCachedSongStreamUrl } from '@server/routes/v1/music/adapter/streamUrl';
import { LOG_MODULE } from '@shared/config/logger';

const log = loggerService.withContext(LOG_MODULE.FFMPEG);

export interface IServerPlayerTrack {
  source: string;
  id: string;
  name: string;
  singer: string;
  /** KTV 本地文件路径（有则直接播放本地文件，跳过在线解析） */
  path?: string;
}

export interface IServerPlayerStatus {
  playing: boolean;
  current: IServerPlayerTrack | null;
  queue: IServerPlayerTrack[];
}

interface IPlayingProcess {
  proc: ReturnType<typeof spawn>;
  track: IServerPlayerTrack;
}

/**
 * 服务器端播放器：把音乐播放到服务器声卡（远程点播机场景）。
 * - 音频输出：ffmpeg 子进程 → 服务器音频设备（Linux PulseAudio；无头服务器需虚拟声卡或映射设备）
 * - 队列：最小化，前端 musicPlayer store 是全量队列，此处只维护当前播放项 + 一组待播（P0 先支持单曲+手动切歌）
 * - 状态：play/pause/stop/next + status 查询，供前端"服务器播放"开关轮询
 */
class ServerPlayerService {
  private ffmpegPath = '';
  private proc: IPlayingProcess | null = null;
  private paused = false;
  private queue: IServerPlayerTrack[] = [];

  /** 初始化：解析 ffmpeg 二进制路径（优先内置，兜底系统 PATH） */
  async init(): Promise<void> {
    if (this.ffmpegPath) return;
    try {
      const bundled = join(HOME_BIN_PATH, getBinaryName('ffmpeg'));
      this.ffmpegPath = (await pathExist(bundled)) ? bundled : getBinaryName('ffmpeg');
    } catch {
      this.ffmpegPath = getBinaryName('ffmpeg');
    }
  }

  /** 播放指定歌曲（替换当前播放项；KTV 本地文件直播，在线歌曲走 stream 代理解析链路） */
  async play(track: IServerPlayerTrack, quality = '320k'): Promise<void> {
    await this.init();
    let input: string;
    if (track.path) {
      // KTV 曲库本地文件（含变调变速产物路径）：直接喂给 ffmpeg，无需在线解析
      input = track.path;
    } else {
      const { stream } = await getCachedSongStreamUrl(track.source, track.id, quality);
      if (!stream?.url) throw new Error(`未获取到播放地址: ${track.name}`);
      input = stream.url;
    }
    this.stop(false);
    this.paused = false;

    // ffmpeg 播放到服务器默认输出设备（仅 Linux 明确指定 PulseAudio；其余平台让 ffmpeg 自动探测）
    const args = ['-loglevel', 'error', '-re', '-i', input];

    if (process.platform === 'linux') args.push('-f', 'pulse', 'default');

    const proc = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    proc.on('error', (err) => {
      log.warn(`[server-player] ffmpeg 启动失败: ${err.message}`);
    });
    proc.on('exit', () => {
      // 播放结束（自然结束或被 stop 清理）→ 清当前项；P0 不自动切下一首，留给前端 next 控制
      if (this.proc?.proc === proc) {
        this.proc = null;
        this.paused = false;
      }
    });
    this.proc = { proc, track };
    log.info(
      `[server-player] 播放: ${track.singer ? `${track.singer} - ` : ''}${track.name} (${track.source}:${track.id})`,
    );
  }

  /** 暂停/恢复（ffmpeg 无原生暂停：POSIX 用 SIGSTOP/SIGCONT；Windows 回退 stop） */
  togglePause(): boolean {
    if (!this.proc) return false;
    this.paused = !this.paused;
    const { proc } = this.proc;

    if (process.platform !== 'win32') {
      proc.kill(this.paused ? 'SIGSTOP' : 'SIGCONT');
    } else if (this.paused) {
      this.stop(false);
    }
    return this.paused;
  }

  /** 停止播放（保留队列；reload=true 时同时清空当前播放项） */
  stop(reload = true): void {
    if (this.proc) {
      this.proc.proc.kill('SIGTERM');
      this.proc = null;
    }
    this.paused = false;
    if (reload) {
      this.queue = [];
    }
  }

  /** 播放下一条队列（无则停止） */
  async next(): Promise<boolean> {
    const track = this.queue.shift();
    if (!track) {
      this.stop();
      return false;
    }
    await this.play(track);
    return true;
  }

  /** 加入待播队列（去重） */
  enqueue(track: IServerPlayerTrack): boolean {
    if (this.queue.some((t) => t.id === track.id && t.source === track.source)) return false;
    this.queue.push(track);
    return true;
  }

  getStatus(): IServerPlayerStatus {
    return {
      playing: !!this.proc && !this.paused,
      current: this.proc?.track ?? null,
      queue: [...this.queue],
    };
  }
}

export const serverPlayerService = new ServerPlayerService();
