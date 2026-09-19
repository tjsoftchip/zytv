import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { dbService } from '@main/services/DbService';
import { analysisQueue } from '@main/services/KtvService/AnalysisQueue';
import { ktvSongsCacheDir } from '@main/services/KtvService/AnalyzerClient';
import { getKtvInitStatus, startKtvEnvInit } from '@main/services/KtvService/envInit';
import {
  hasCustomKtvSongsDir,
  ktvSongsDir,
  ktvSongsDirDefault,
  setKtvSongsDir,
} from '@main/services/KtvService/ktvPath';
import { lrclibCandidates } from '@main/services/KtvService/LyricsService';
import { ensureKtvModels, getKtvReadiness } from '@main/services/KtvService/readiness';
import type { IShiftSong } from '@main/services/KtvService/ShiftService';
import {
  detectArtifactKey,
  ktvVariantTranscriptPath,
  shiftKey,
  shiftTempo,
  transcriptPath,
  transposeKeyName,
} from '@main/services/KtvService/ShiftService';
import { scanDirectory } from '@main/services/KtvService/SongScanner';
import { ensureDir, readFile, saveFile } from '@main/utils/file';
import type { AnalyzeKtvBody, CancelKtvBody, GetKtvPageQuery, ScanKtvBody, ShiftKtvBody } from '@server/schemas/v1/ktv';
import {
  analyzeSchema,
  artifactsClearSchema,
  cancelSchema,
  envInitSchema,
  envInitStatusSchema,
  ktvConfigSaveSchema,
  ktvConfigSchema,
  lyricsGetSchema,
  lyricsSaveSchema,
  lyricsSearchSchema,
  pageSchema,
  readinessSchema,
  scanSchema,
  scoreAddSchema,
  scoreBySongSchema,
  scoreRankSchema,
  shiftSchema,
  songSchema,
  statusSchema,
} from '@server/schemas/v1/ktv';
import { isArrayEmpty, isStrEmpty } from '@shared/modules/validate';
import type { FastifyPluginAsync } from 'fastify';

const API_PREFIX = 'ktv';

/** 预存歌词文件（align 模式：{"lines": [...]}，Python align_lyrics 直接读取；synced 为 LRC 播放高亮） */
const lyricsPathOf = (hash: string): string => join(ktvSongsCacheDir(), `${hash}.lyrics.json`);

/** 读取已保存歌词（无文件返回 { lines: [], synced: null }） */
const readLyricsData = async (hash: string): Promise<{ lines: string[]; synced: string | null }> => {
  try {
    const raw = await readFile(lyricsPathOf(hash), 'utf8');
    if (!raw) return { lines: [], synced: null };
    const data = JSON.parse(raw) as { lines?: unknown; synced?: unknown };
    const lines = Array.isArray(data.lines) ? data.lines.map(String).filter((l) => l.trim() !== '') : [];
    const synced = typeof data.synced === 'string' && data.synced.trim() !== '' ? data.synced : null;
    return { lines, synced };
  } catch {
    return { lines: [], synced: null };
  }
};

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  // GET /api/v1/ktv/config —— 产物/歌词保存目录配置（自定义 or 默认）
  fastify.get(
    `/${API_PREFIX}/config`,
    {
      schema: ktvConfigSchema,
    },
    async (_req, reply) => {
      try {
        return reply.code(200).send({
          code: 0,
          msg: 'ok',
          data: {
            dir: ktvSongsDir(),
            defaultDir: ktvSongsDirDefault(),
            customDir: hasCustomKtvSongsDir() ? ktvSongsDir() : '',
          },
        });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/config —— 设置自定义产物/歌词目录（空串恢复默认）
  fastify.post<{ Body: { dir: string } }>(
    `/${API_PREFIX}/config`,
    { schema: ktvConfigSaveSchema },
    async (req, reply) => {
      try {
        const dir = (req.body?.dir ?? '').trim();
        if (dir) {
          await ensureDir(dir);
        }
        setKtvSongsDir(dir);
        return reply.code(200).send({
          code: 0,
          msg: 'ok',
          data: {
            dir: ktvSongsDir(),
            defaultDir: ktvSongsDirDefault(),
            customDir: dir,
          },
        });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/artifacts/clear —— 清理单曲分析产物（保留源音频与下载歌词），便于重新分析
  fastify.post<{ Body: { hash: string } }>(
    `/${API_PREFIX}/artifacts/clear`,
    { schema: artifactsClearSchema },
    async (req, reply) => {
      try {
        const hash = (req.body?.hash ?? '').trim();
        if (isStrEmpty(hash)) {
          return reply.code(400).send({ code: -1, msg: 'hash is required', data: null });
        }
        const dir = ktvSongsDir();
        let cleared = 0;
        try {
          const entries = await readdir(dir, { withFileTypes: true });
          // 只删分析产物（stems/transcript），保留 {hash}.lyrics.json（align 输入）与源音频
          const prefixes = [`${hash}_vocals`, `${hash}_instrumental`, `${hash}_transcript`];
          for (const entry of entries) {
            if (!entry.isFile()) continue;
            if (!prefixes.some((p) => entry.name.startsWith(p))) continue;
            try {
              await rm(join(dir, entry.name), { force: true });
              cleared += 1;
            } catch {
              /* 单个删除失败不阻断其余 */
            }
          }
        } catch {
          /* 产物目录不存在 → 视为已清空 */
        }
        await dbService.ktv.update([hash], {
          isAnalyzed: false,
          key: null,
          overrideKey: null,
          language: null,
          transcriptSource: null,
          noStems: false,
          error: null,
        });
        return reply.code(200).send({ code: 0, msg: 'ok', data: { cleared } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/ktv/readiness —— 首次使用环境检查（venv/ffmpeg/模型缓存）
  fastify.get(
    `/${API_PREFIX}/readiness`,
    {
      schema: readinessSchema,
    },
    async (_req, reply) => {
      try {
        // 模型缺失时尝试用内置资源自动初始化（幂等），让 checks 反映初始化结果
        await ensureKtvModels();
        const readiness = await getKtvReadiness();
        return reply.code(200).send({ code: 0, msg: 'ok', data: readiness });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/env/init —— 一键初始化（venv 构建 + 模型下载），异步执行
  fastify.post(
    `/${API_PREFIX}/env/init`,
    {
      schema: envInitSchema,
    },
    async (_req, reply) => {
      try {
        const status = await startKtvEnvInit();
        return reply.code(200).send({ code: 0, msg: 'ok', data: status });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/ktv/env/status —— 一键初始化进度（前端轮询）
  fastify.get(
    `/${API_PREFIX}/env/status`,
    {
      schema: envInitStatusSchema,
    },
    async (_req, reply) => {
      try {
        const status = getKtvInitStatus();
        return reply.code(200).send({ code: 0, msg: 'ok', data: status });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/scan —— 扫描目录入库
  fastify.post<{ Body: ScanKtvBody }>(
    `/${API_PREFIX}/scan`,
    {
      schema: scanSchema,
    },
    async (req, reply) => {
      try {
        const { dir, force = false } = req.body;

        if (isStrEmpty(dir)) {
          return reply.code(400).send({ code: -1, msg: 'dir is required', data: null });
        }

        const result = await scanDirectory(dir, { force });
        let added = 0;
        const keepPaths: string[] = [];

        for (const song of result.songs) {
          try {
            const existing = await dbService.ktv.getByPath(song.path);
            // 已分析过的记录保持分析状态；仅更新元数据
            await dbService.ktv.upsertByPath({
              ...song,
              ...(existing
                ? {
                    isAnalyzed: existing.isAnalyzed,
                    language: existing.language,
                    transcriptSource: existing.transcriptSource,
                    key: existing.key,
                    overrideKey: existing.overrideKey,
                    tempo: existing.tempo,
                    keyOffset: existing.keyOffset,
                    noStems: existing.noStems,
                    error: existing.error,
                  }
                : {
                    isAnalyzed: false,
                    language: null,
                    transcriptSource: null,
                    key: null,
                    overrideKey: null,
                    tempo: 1,
                    keyOffset: 0,
                    noStems: false,
                    error: null,
                  }),
            });
            added += 1;
            keepPaths.push(song.path);
          } catch (error) {
            result.errors.push(`${song.path}: ${(error as Error).message}`);
          }
        }

        // 清理该目录下已消失/移走的文件记录（限定本次扫描目录范围）
        await dbService.ktv.removeStale(dir, keepPaths);

        return reply.code(200).send({
          code: 0,
          msg: 'ok',
          data: { total: result.total, added, errors: result.errors },
        });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/ktv/songs —— 分页列表
  fastify.get<{ Querystring: GetKtvPageQuery }>(
    `/${API_PREFIX}/songs`,
    {
      schema: pageSchema,
    },
    async (req, reply) => {
      try {
        const { pageNum = 1, pageSize = 20, kw, analyzed } = req.query;
        const resp = await dbService.ktv.page(pageNum, pageSize, kw, analyzed);

        // 产物存在性自愈：用户可能更换保存目录 / 手动删除产物，而 DB isAnalyzed
        // 仍为 true —— 列表返回前校验当前产物目录里是否真有该 hash 的分析产物，
        // 缺失则视为"未分析"并写回 DB，避免显示"已分析"却无产物可播。
        const list = resp?.list;
        if (Array.isArray(list) && list.some((song: any) => song.isAnalyzed)) {
          let fileNames: string[] = [];
          try {
            fileNames = await readdir(ktvSongsDir());
          } catch {
            /* 产物目录不存在 → 全部视为未分析 */
          }
          const artifactSet = new Set(
            fileNames.filter((name) => name.includes('_')).map((name) => name.slice(0, name.indexOf('_'))),
          );
          const staleIds: string[] = [];
          for (const song of list) {
            // 注意 {hash}.lyrics.json 是歌词文件（点号分隔），不算分析产物（下划线分隔）
            if (song.isAnalyzed && !artifactSet.has(song.id)) {
              song.isAnalyzed = false;
              staleIds.push(song.id);
            }
          }
          if (staleIds.length) {
            await dbService.ktv.update(staleIds, { isAnalyzed: false }).catch(() => {});
          }
        }

        return reply.code(200).send({ code: 0, msg: 'ok', data: resp });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/ktv/song/:hash —— 单曲（供播放器按 hash 直接取曲，避免依赖列表页命中）
  fastify.get<{ Params: { hash: string } }>(
    `/${API_PREFIX}/song/:hash`,
    {
      schema: songSchema,
    },
    async (req, reply) => {
      try {
        const { hash } = req.params;
        const song = await dbService.ktv.get(hash);
        if (!song) {
          return reply.code(400).send({ code: -1, msg: `Song not found: ${hash}`, data: null });
        }
        return reply.code(200).send({ code: 0, msg: 'ok', data: song });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/ktv/lyrics/:hash —— 读取已保存歌词行
  fastify.get<{ Params: { hash: string } }>(
    `/${API_PREFIX}/lyrics/:hash`,
    { schema: lyricsGetSchema },
    async (req, reply) => {
      try {
        const { hash } = req.params;
        const data = await readLyricsData(hash);
        return reply.code(200).send({ code: 0, msg: 'ok', data });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/lyrics/save —— 保存歌词行（lines + 可选 synced LRC）到 {hash}.lyrics.json
  fastify.post<{ Body: { hash: string; lines: string[]; synced?: string | null } }>(
    `/${API_PREFIX}/lyrics/save`,
    { schema: lyricsSaveSchema },
    async (req, reply) => {
      try {
        const { hash, lines, synced } = req.body;
        if (isStrEmpty(hash)) {
          return reply.code(400).send({ code: -1, msg: 'hash is required', data: null });
        }
        const cleaned = (Array.isArray(lines) ? lines : []).map((l) => String(l).trim()).filter((l) => l !== '');
        const payload: { lines: string[]; synced?: string | null } = { lines: cleaned };
        // synced LRC 文本可选：播放页按 [mm:ss] 时间轴渲染滚动歌词
        if (typeof synced === 'string' && synced.trim() !== '') payload.synced = synced;
        await saveFile(lyricsPathOf(hash), JSON.stringify(payload, null, 2), 'utf8');
        return reply.code(200).send({ code: 0, msg: 'ok', data: { saved: cleaned.length } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/lyrics/search —— LRCLIB 候选搜索（按歌曲元数据）
  fastify.post<{ Body: { hash: string } }>(
    `/${API_PREFIX}/lyrics/search`,
    { schema: lyricsSearchSchema },
    async (req, reply) => {
      try {
        const { hash } = req.body;
        const song = await dbService.ktv.get(hash);
        if (!song) {
          return reply.code(400).send({ code: -1, msg: `Song not found: ${hash}`, data: null });
        }
        const list = await lrclibCandidates({
          title: song.title,
          artist: song.artist,
          album: song.album ?? '',
          durationSecs: song.durationSecs ?? 0,
        });
        return reply.code(200).send({ code: 0, msg: 'ok', data: { list } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/analyze —— 入队分析
  fastify.post<{ Body: AnalyzeKtvBody }>(
    `/${API_PREFIX}/analyze`,
    {
      schema: analyzeSchema,
    },
    async (req, reply) => {
      try {
        const { hashes, all, separator, engine } = req.body;

        const paramsBuilder =
          separator || engine
            ? (_hash: string) => ({
                separator: (separator ?? 'karaoke') as 'karaoke' | 'demucs',
                engine: (engine ?? 'whisper') as 'whisper' | 'parakeet',
                alignBackend: 'whisperx' as const,
              })
            : undefined;

        if (all) {
          const pending = await dbService.ktv.page(1, 10_000, undefined, false);
          const enqueued = analysisQueue.enqueue(
            pending.list.map((song) => song.id),
            paramsBuilder,
          );
          return reply.code(200).send({ code: 0, msg: 'ok', data: { enqueued } });
        }

        if (isArrayEmpty(hashes)) {
          return reply.code(400).send({ code: -1, msg: 'hashes or all is required', data: null });
        }

        const enqueued = analysisQueue.enqueue(hashes!, paramsBuilder);
        return reply.code(200).send({ code: 0, msg: 'ok', data: { enqueued } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/analysis/cancel —— 取消分析
  fastify.post<{ Body: CancelKtvBody }>(
    `/${API_PREFIX}/analysis/cancel`,
    {
      schema: cancelSchema,
    },
    async (req, reply) => {
      try {
        const { hashes, all } = req.body;
        const cancelled = all ? await analysisQueue.cancelAll() : await analysisQueue.cancel(hashes ?? []);
        return reply.code(200).send({ code: 0, msg: 'ok', data: { cancelled } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/ktv/analysis —— 队列状态
  fastify.get(
    `/${API_PREFIX}/analysis`,
    {
      schema: statusSchema,
    },
    async (_req, reply) => {
      try {
        const status = analysisQueue.status();
        return reply.code(200).send({ code: 0, msg: 'ok', data: status });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/shift —— 变调/变速播放路径解析（复用 ShiftService，缺变体时生成）
  fastify.post<{ Body: ShiftKtvBody }>(
    `/${API_PREFIX}/shift`,
    {
      schema: shiftSchema,
    },
    async (req, reply) => {
      try {
        const { hash, keyOffset = 0, tempo = 1 } = req.body;
        const song = await dbService.ktv.get(hash);
        if (!song) {
          return reply.code(400).send({ code: -1, msg: `Song not found: ${hash}`, data: null });
        }

        const cache = ktvSongsCacheDir();
        // DB key 缺失（如无人声样本调性检测失败）时，从已有分离产物反推 canonical key，
        // 避免 shift 请求被 400 硬拒 —— 产物存在即可正常播放/变调
        let baseKey = song.overrideKey ?? song.key ?? null;
        if (!baseKey) {
          baseKey = await detectArtifactKey(cache, song.id);
        }
        const effectiveTempo = Number.isFinite(tempo) && tempo > 0 ? Math.round(tempo * 10) / 10 : 1;

        // no_stems：无 stems，仅原曲可播
        if (song.noStems) {
          return reply.code(200).send({
            code: 0,
            msg: 'ok',
            data: {
              hash,
              key: baseKey ?? '',
              tempo: effectiveTempo,
              cached: true,
              original: song.path,
              vocals: song.path,
              instrumental: song.path,
              transcript: transcriptPath(cache, hash),
            },
          });
        }

        if (!baseKey) {
          // 未分析（无 key 亦无产物）：400 提示先分析；前端据此回退原曲并提示
          return reply
            .code(400)
            .send({ code: -1, msg: 'Song is not analyzed (no key available). Analyze it first.', data: null });
        }

        const targetKey = transposeKeyName(baseKey, keyOffset);
        const songLike: IShiftSong = {
          hash: song.id,
          path: song.path,
          key: baseKey,
          overrideKey: song.overrideKey,
          tempo: song.tempo ?? 1,
          keyOffset,
          noStems: Boolean(song.noStems),
        };

        // 先变调（canonical key → targetKey，tempo=1.0）
        const shiftResult = await shiftKey(songLike, baseKey, targetKey, cache);

        // 再变速：必须基于变调后的 targetKey 生成变体（先变调后变速叠加生效）。
        // 此前用 baseKey 会导致变速产物（及 tempo=1.0 时的 canonical stems）优先
        // 返回、覆盖变调结果 —— 表现为"变调无效果"。
        const tempoResult = await shiftTempo(songLike, targetKey, effectiveTempo, cache);

        // 取 tempo 变体的路径（如果 tempo=1.0，shiftTempo 返回 targetKey 的 canonical stems）
        const resultTranscript =
          effectiveTempo !== 1 ? ktvVariantTranscriptPath(cache, hash, effectiveTempo) : transcriptPath(cache, hash);

        return reply.code(200).send({
          code: 0,
          msg: 'ok',
          data: {
            hash: song.id,
            key: targetKey,
            tempo: effectiveTempo,
            cached: shiftResult.cached && tempoResult.cached,
            original: song.path,
            vocals: tempoResult.vocals_path ?? shiftResult.vocals_path ?? '',
            instrumental: tempoResult.instrumental_path ?? shiftResult.instrumental_path ?? '',
            transcript: resultTranscript,
          },
        });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // POST /api/v1/ktv/score —— 演唱结束提交最终分（排行/VS 数据源）
  fastify.post<{
    Body: { songHash: string; songTitle?: string; singer?: string; score: number; mode?: 'solo' | 'duet' };
  }>(`/${API_PREFIX}/score`, { schema: scoreAddSchema }, async (req, reply) => {
    try {
      const { songHash, songTitle = '', singer = '', score, mode = 'solo' } = req.body;
      const dbRes = await dbService.ktvScores.add({ songHash, songTitle, singer, score, mode } as never);
      return reply.code(200).send({ code: 0, msg: 'ok', data: dbRes[0] ?? null });
    } catch (error) {
      fastify.log.error(error);
      return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
    }
  });

  // GET /api/v1/ktv/score/rank —— 排行榜（today/week/all + 关键词）
  fastify.get<{ Querystring: { range?: 'today' | 'week' | 'all'; kw?: string; limit?: number } }>(
    `/${API_PREFIX}/score/rank`,
    { schema: scoreRankSchema },
    async (req, reply) => {
      try {
        const { range = 'all', kw, limit = 50 } = req.query;
        let since = 0;
        if (range === 'today') {
          const d = new Date();
          d.setHours(0, 0, 0, 0);
          since = d.getTime();
        } else if (range === 'week') {
          since = Date.now() - 7 * 24 * 60 * 60 * 1000;
        }
        const list = await dbService.ktvScores.rank(since, kw, limit);
        return reply.code(200).send({ code: 0, msg: 'ok', data: list });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  // GET /api/v1/ktv/score/song/:hash —— 同曲历史成绩（VS 对比，按分数降序）
  fastify.get<{ Params: { hash: string }; Querystring: { singer?: string } }>(
    `/${API_PREFIX}/score/song/:hash`,
    { schema: scoreBySongSchema },
    async (req, reply) => {
      try {
        const { hash } = req.params;
        const { singer } = req.query;
        const list = await dbService.ktvScores.bySong(hash, singer);
        return reply.code(200).send({ code: 0, msg: 'ok', data: list });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
