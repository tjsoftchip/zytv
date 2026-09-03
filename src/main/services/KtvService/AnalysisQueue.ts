/**
 * AnalysisQueue —— 移植自 Nightingale `app-core/src/analyzer.rs` 的
 * AnalysisQueue / spawn_worker 语义：同一时刻只派发一个任务给 AnalyzerClient，
 * 其余任务 FIFO 排队；支持取消；状态快照供 Fastify 轮询。
 *
 * 持久化：ktv_songs.isAnalyzed / error 记录最终状态；运行中的队列在内存，
 * 应用重启后通过 restorePending 把"未分析且无错误"的歌曲重新入队。
 */

import { join } from 'node:path';

import { loggerService } from '@logger';
import { dbService } from '@main/services/DbService';
import { readFile } from '@main/utils/file';
import { LOG_MODULE } from '@shared/config/logger';
import type { IKtvAnalysisItem, IKtvAnalysisStatus, IKtvTranscript } from '@shared/types/ktv';

import type { IAnalyzeParams } from './AnalyzerClient';
import { AnalyzerClient, ktvSongsCacheDir } from './AnalyzerClient';

const logger = loggerService.withContext(LOG_MODULE.KTV);

type QueueStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

interface IQueueEntry {
  hash: string;
  status: QueueStatus;
  pct: number;
  msg: string;
  error: string | null;
  /** 入队时指定的分析参数（由上层构建），覆盖默认值 */
  params?: Omit<IAnalyzeParams, 'hash' | 'cachePath' | 'audioPath'>;
}

export class AnalysisQueue {
  private entries = new Map<string, IQueueEntry>();
  private queue: string[] = [];
  private running = false;
  private readonly client: AnalyzerClient;

  /** 进度回调（hash, pct, msg），由 Fastify 层转 SSE/轮询 */
  onProgress: ((hash: string, pct: number, msg: string) => void) | null = null;

  constructor(client: AnalyzerClient = new AnalyzerClient()) {
    this.client = client;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get pendingCount(): number {
    return this.queue.length + (this.running ? 1 : 0);
  }

  /**
   * 入队一个或多个哈希。去重：已在队列/运行中/已完成的跳过。
   */
  enqueue(
    hashes: string[],
    paramsBuilder?: (hash: string) => Omit<IAnalyzeParams, 'hash' | 'cachePath' | 'audioPath'>,
  ): number {
    let newly = 0;
    for (const hash of hashes) {
      const existing = this.entries.get(hash);
      if (existing && (existing.status === 'queued' || existing.status === 'running' || existing.status === 'done')) {
        continue;
      }

      // 允许重试失败项
      this.entries.set(hash, {
        hash,
        status: 'queued',
        pct: 0,
        msg: 'queued',
        error: null,
        params: paramsBuilder?.(hash),
      });
      this.queue.push(hash);
      newly += 1;
    }

    logger.debug(`[ktv] enqueue: ${newly} new (total queue=${this.queue.length})`);
    this.pump();
    return newly;
  }

  /**
   * 取消指定哈希：队列中的直接移除；运行中的中断 Python 服务（将丢弃当前任务）。
   */
  async cancel(hashes: string[]): Promise<number> {
    const target = new Set(hashes);
    let affected = 0;

    this.queue = this.queue.filter((hash) => {
      if (target.has(hash)) {
        this.entries.get(hash)!.status = 'cancelled';
        affected += 1;
        return false;
      }
      return true;
    });

    if (this.running) {
      const activeHash = this.queueActiveHash();
      if (activeHash && target.has(activeHash)) {
        await this.client.kill();
        const entry = this.entries.get(activeHash)!;
        entry.status = 'cancelled';
        entry.msg = 'cancelled';
        affected += 1;
        this.running = false;
        this.pump();
      }
    }

    return affected;
  }

  /** 取消全部 */
  async cancelAll(): Promise<number> {
    const all = [...this.entries.values()]
      .filter((e) => e.status === 'queued' || e.status === 'running')
      .map((e) => e.hash);
    return await this.cancel(all);
  }

  /** 状态快照（Fastify GET /analysis） */
  status(): IKtvAnalysisStatus {
    return {
      running: this.running,
      pending: this.queue.length > 0,
      device: this.client.device,
      items: [...this.entries.values()].map(
        (e): IKtvAnalysisItem => ({
          hash: e.hash,
          pct: e.pct,
          msg: e.msg,
          status: e.status,
          error: e.error,
        }),
      ),
    };
  }

  /**
   * 启动时恢复：把库中"未分析且无错误"的歌曲重新入队（上次会话未完成的任务）。
   */
  async restorePending(): Promise<number> {
    try {
      const all = await dbService.ktv.all();
      const pending = all.filter((song) => !song.isAnalyzed && !song.error).map((song) => song.id);
      if (pending.length === 0) return 0;
      logger.info(`[ktv] Restoring ${pending.length} pending analyses`);
      return this.enqueue(pending);
    } catch (error) {
      logger.warn(`[ktv] restorePending failed: ${(error as Error).message}`);
      return 0;
    }
  }

  /** 优雅关闭底层分析器（应用退出时调用，幂等）。 */
  async shutdown(): Promise<void> {
    await this.client.shutdown();
  }

  // ─── 内部实现 ───────────────────────────────────────────────────────

  private queueActiveHash(): string | null {
    for (const e of this.entries.values()) {
      if (e.status === 'running') return e.hash;
    }
    return null;
  }

  /** 串行消费队列：无任务时退出，否则取队首交给 AnalyzerClient */
  private pump(): void {
    if (this.running) return;
    if (this.queue.length === 0) return;

    const hash = this.queue.shift()!;
    const entry = this.entries.get(hash);
    if (!entry || entry.status === 'cancelled') {
      this.pump();
      return;
    }

    this.running = true;
    entry.status = 'running';
    entry.pct = 0;
    entry.msg = 'starting';
    entry.error = null;

    void this.runOne(hash, entry);
  }

  private async runOne(hash: string, entry: IQueueEntry): Promise<void> {
    const cachePath = ktvSongsCacheDir();
    const song = await dbService.ktv.get(hash);

    try {
      if (!song) {
        throw new Error(`Song not found in library: ${hash}`);
      }

      const params = entry.params ?? {
        separator: 'karaoke',
        engine: 'whisper',
        alignBackend: 'whisperx',
      };
      // 预存歌词（{hash}.lyrics.json）存在 → align 模式：Python 用歌词行做强制对齐，
      // 比全量转写更准（歌词来源：LRCLIB 搜索/手动编辑）
      const lyricsFile = join(cachePath, `${hash}.lyrics.json`);
      const lyricsLines = await readFile(lyricsFile, 'utf8').catch(() => null);
      let lyricsPath: string | undefined;
      if (lyricsLines) {
        try {
          const parsed = JSON.parse(lyricsLines) as { lines?: unknown };
          const lines = Array.isArray(parsed.lines)
            ? parsed.lines.filter((l) => typeof l === 'string' && (l as string).trim() !== '')
            : [];
          if (lines.length > 0) lyricsPath = lyricsFile;
        } catch {
          // 损坏的歌词 json 忽略，走全量转写
        }
      }
      await this.client.analyze({ hash, audioPath: song.path, cachePath, ...params, lyricsPath }, (event) => {
        if (event.type === 'progress') {
          entry.pct = event.pct;
          entry.msg = event.msg;
          this.onProgress?.(hash, event.pct, event.msg);
        }
      });

      entry.status = 'done';
      entry.pct = 100;
      entry.msg = 'done';
      // 写回分析结果：transcript.json 中的 key/tempo/language/source 回填歌曲记录，
      // 供后续变调变速（ShiftService）与歌词展示直接使用（overrideKey 用户覆盖不动）
      try {
        const transcriptRaw = await readFile(join(cachePath, `${hash}_transcript.json`));
        const transcript = JSON.parse(transcriptRaw ?? '{}') as Partial<IKtvTranscript>;
        await dbService.ktv.update([hash], {
          isAnalyzed: true,
          error: null,
          ...(typeof transcript.key === 'string' ? { key: transcript.key, overrideKey: null, keyOffset: 0 } : {}),
          ...(typeof transcript.tempo === 'number' ? { tempo: transcript.tempo } : {}),
          ...(typeof transcript.language === 'string' ? { language: transcript.language } : {}),
          ...(typeof transcript.source === 'string' ? { transcriptSource: transcript.source } : {}),
        });
      } catch (readError) {
        logger.warn(`[ktv] Failed to persist analysis metadata for ${hash}: ${(readError as Error).message}`);
        await dbService.ktv.update([hash], { isAnalyzed: true, error: null });
      }
    } catch (error) {
      entry.status = 'error';
      entry.error = (error as Error).message;
      entry.msg = 'error';
      logger.warn(`[ktv] Analyze failed ${hash}: ${entry.error}`);
      await dbService.ktv.update([hash], { error: entry.error });
    } finally {
      this.running = false;
      this.pump();
    }
  }
}

export const analysisQueue = new AnalysisQueue();
