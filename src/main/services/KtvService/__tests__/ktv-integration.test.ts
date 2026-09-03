import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { scanDirectory } from '../SongScanner';

// vi.mock 工厂会被 hoist 到文件顶部执行，因此 mock 变量必须用 vi.hoisted 定义，
// 否则工厂引用时触发 TDZ（Cannot access before initialization）。
const { ktvDb, mockAnalyze, mockKill } = vi.hoisted(() => ({
  ktvDb: {
    get: vi.fn(),
    update: vi.fn(),
    all: vi.fn(),
  },
  mockAnalyze:
    vi.fn<
      (params: { hash: string }, cb: (ev: { type: string; pct?: number; msg?: string }) => void) => Promise<void>
    >(),
  mockKill: vi.fn().mockResolvedValue(undefined),
}));

// ── 恢复真实文件系统（main.setup.ts 全局 mock 了 node:os/node:fs）──
vi.mock('node:os', async () => {
  const actual = await vi.importActual('node:os');
  return { ...actual };
});
vi.mock('node:fs', async () => {
  const actual = await vi.importActual('node:fs');
  return actual;
});
vi.mock('node:fs/promises', async () => {
  const actual = await vi.importActual('node:fs/promises');
  return actual;
});

// ── mock AnalyzerClient：可编程的成功/失败/进度（mockAnalyze/mockKill 见 vi.hoisted）──

vi.mock('../AnalyzerClient', () => ({
  AnalyzerClient: class {
    device: string | null = 'cpu';
    analyze = mockAnalyze;
    kill = mockKill;
  },
  ktvSongsCacheDir: () => '/mock/ktv/songs',
  ktvCacheDir: () => '/mock/ktv',
  ktvModelsDir: () => '/mock/ktv/models',
}));

// ── mock DbService.ktv：记录 update 落库调用（ktvDb 见 vi.hoisted）──
vi.mock('@main/services/DbService', () => ({
  dbService: { ktv: ktvDb },
}));

// ffmpeg 不可用时回退文件名元数据
vi.mock('@main/services/FFmpegService', () => ({
  ffmpegService: { getInfo: vi.fn().mockResolvedValue(null) },
}));
vi.mock('@main/utils/file', () => ({
  pathExist: vi.fn().mockResolvedValue(true),
  // AnalysisQueue.runOne 会探测预存歌词文件（{hash}.lyrics.json）；测试中无歌词 → 返回 null
  readFile: vi.fn().mockResolvedValue(null),
}));

import { AnalysisQueue as RealAnalysisQueue } from '../AnalysisQueue';
import { AnalyzerClient as MockClient } from '../AnalyzerClient';

describe('ktv integration: scan → analyze → poll → done', () => {
  let dir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    dir = await mkdtemp(join(tmpdir(), 'ktv-int-'));
    ktvDb.update.mockResolvedValue([]);
    ktvDb.all.mockResolvedValue([]);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('scan finds songs, analyze completes and persists isAnalyzed', async () => {
    // 1. 准备真实音频文件（内容任意，scanner 只按扩展名/哈希处理）
    await writeFile(join(dir, 'song-a.mp3'), 'audio-a');
    await writeFile(join(dir, 'song-b.flac'), 'audio-b');
    await writeFile(join(dir, 'notes.txt'), 'not media');

    // 2. scan
    const scan = await scanDirectory(dir);
    expect(scan.songs).toHaveLength(2);

    // 3. mock analyzer：对每个 hash 成功并推进度
    ktvDb.get.mockImplementation(async (hash: string) => ({
      id: hash,
      path: join(dir, hash === scan.songs[0].id ? 'song-a.mp3' : 'song-b.flac'),
      title: hash,
      isAnalyzed: false,
      error: null,
    }));
    mockAnalyze.mockImplementation(async ({ hash }, cb) => {
      cb({ type: 'progress', pct: 30, msg: 'separating' });
      cb({ type: 'progress', pct: 80, msg: 'transcribing' });
      void hash;
    });

    // 4. enqueue + 轮询
    const queue = new RealAnalysisQueue(new MockClient());
    const added = queue.enqueue(scan.songs.map((s) => s.id));
    expect(added).toBe(2);

    await vi.waitFor(
      () => {
        const st = queue.status();
        expect(st.running).toBe(false);
        expect(st.items.filter((i) => i.status === 'done')).toHaveLength(2);
      },
      { timeout: 5000 },
    );

    // 5. DB 落库：AnalysisQueue 对每个 hash 单独 update 为 isAnalyzed
    expect(ktvDb.update).toHaveBeenCalledTimes(2);
    for (const song of scan.songs) {
      expect(ktvDb.update).toHaveBeenCalledWith([song.id], { isAnalyzed: true, error: null });
    }
    // 进度回调已触发
    expect(mockAnalyze).toHaveBeenCalledTimes(2);
  });

  it('failed analysis records error in DB and continues queue', async () => {
    await writeFile(join(dir, 'song-c.mp3'), 'audio-c');
    await writeFile(join(dir, 'song-d.flac'), 'audio-d');
    const scan = await scanDirectory(dir);
    expect(scan.songs).toHaveLength(2);

    ktvDb.get.mockImplementation(async (hash: string) => ({
      id: hash,
      path: join(dir, 'song-c.mp3'),
      title: hash,
      isAnalyzed: false,
      error: null,
    }));

    // 第一个失败、第二个成功
    mockAnalyze.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined);

    const queue = new RealAnalysisQueue(new MockClient());
    queue.enqueue(scan.songs.map((s) => s.id));

    await vi.waitFor(
      () => {
        const st = queue.status();
        expect(st.running).toBe(false);
        expect(st.items.find((i) => i.status === 'error')?.error).toContain('boom');
        expect(st.items.filter((i) => i.status === 'done')).toHaveLength(1);
      },
      { timeout: 5000 },
    );

    // 失败项以 error 落库，成功项以 isAnalyzed 落库
    expect(ktvDb.update).toHaveBeenCalledWith(expect.any(Array), { error: 'boom' });
    expect(ktvDb.update).toHaveBeenCalledWith(expect.any(Array), { isAnalyzed: true, error: null });
  });

  it('cancel removes queued items and kills the running one', async () => {
    await writeFile(join(dir, 'song-d.mp3'), 'audio-d');
    await writeFile(join(dir, 'song-e.mp3'), 'audio-e');
    const scan = await scanDirectory(dir);
    const [h1, h2] = scan.songs.map((s) => s.id);

    ktvDb.get.mockImplementation(async (hash: string) => ({
      id: hash,
      path: join(dir, 'song-d.mp3'),
      title: hash,
      isAnalyzed: false,
      error: null,
    }));

    // 第一个任务挂起（不 resolve），第二个排队
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    mockAnalyze.mockImplementation(async ({ hash }, cb) => {
      void hash;
      void cb;
      if (hash === h1) await gate;
    });

    const queue = new RealAnalysisQueue(new MockClient());
    queue.enqueue([h1, h2]);

    await vi.waitFor(() => {
      expect(queue.status().items.find((i) => i.hash === h1)?.status).toBe('running');
    });

    // 取消 h2（队列中）与 h1（运行中）
    const affected = await queue.cancel([h1, h2]);
    expect(affected).toBe(2);
    expect(mockKill).toHaveBeenCalled();

    const st = queue.status();
    expect(st.items.find((i) => i.hash === h1)?.status).toBe('cancelled');
    expect(st.items.find((i) => i.hash === h2)?.status).toBe('cancelled');

    release();
    await vi.waitFor(() => expect(queue.status().running).toBe(false));
  });
});
