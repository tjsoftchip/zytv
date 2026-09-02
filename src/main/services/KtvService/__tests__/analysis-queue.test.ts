import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AnalysisQueue } from '../AnalysisQueue';
import { AnalyzerClient as MockAnalyzerClient } from '../AnalyzerClient';

// mock AnalyzerClient 构造依赖（KtvService 内部 import）
vi.mock('../AnalyzerClient', () => ({
  AnalyzerClient: class {
    device: string | null = 'cpu';
    analyze = vi.fn();
    kill = vi.fn().mockResolvedValue(undefined);
  },
  ktvSongsCacheDir: () => '/mock/ktv/songs',
  ktvCacheDir: () => '/mock/ktv',
  ktvModelsDir: () => '/mock/ktv/models',
}));

// mock DbService 的 ktv 访问器
vi.mock('@main/services/DbService', () => ({
  dbService: {
    ktv: {
      get: vi.fn().mockResolvedValue({ id: 'a', path: '/mock/a.mp3' }),
      update: vi.fn().mockResolvedValue([]),
      all: vi.fn().mockResolvedValue([]),
    },
  },
}));

describe('analysisQueue', () => {
  let queue: AnalysisQueue;
  let mockClient: InstanceType<typeof MockAnalyzerClient>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockClient = new MockAnalyzerClient();
    queue = new AnalysisQueue(mockClient);
  });

  it('enqueues unique hashes and dedupes repeats', () => {
    const added = queue.enqueue(['a', 'b', 'a']);
    expect(added).toBe(2);
    // pump 会立即消费队首，因此 pending 只剩 1（b 在队中；a 被消费）
    const status = queue.status();
    expect(status.items.filter((i) => i.status === 'queued')).toHaveLength(1);
  });

  it('marks consumed item running and starts analyzer', async () => {
    queue.enqueue(['a']);
    await vi.waitFor(() => {
      expect(mockClient.analyze).toHaveBeenCalled();
    });
  });

  it('does not re-enqueue done items', async () => {
    // 模拟 a 已完成
    queue.enqueue(['a']);
    await vi.waitFor(() => expect(mockClient.analyze).toHaveBeenCalled());
    const { dbService } = await import('@main/services/DbService');
    (dbService.ktv.update as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const added = queue.enqueue(['a']);
    expect(added).toBe(0);
  });

  it('re-enqueues failed items (retry)', () => {
    queue.enqueue(['x']);
    const client = queue as any;
    client.running = false;
    client.queue = [];
    client.entries.get('x')!.status = 'error';
    client.entries.get('x')!.error = 'boom';

    const added = queue.enqueue(['x']);
    expect(added).toBe(1);
  });

  it('cancel removes queued items', async () => {
    queue.enqueue(['b']);
    const client = queue as any;
    client.running = true; // 阻止 pump 消费，b 保持 queued
    client.queue = ['b'];
    client.entries.get('b')!.status = 'queued';

    const cancelled = await queue.cancel(['b']);
    expect(cancelled).toBe(1);
    const status = queue.status();
    expect(status.items.find((i) => i.hash === 'b')?.status).toBe('cancelled');
  });

  it('status snapshot shape', () => {
    queue.enqueue(['a']);
    const status = queue.status();
    expect(typeof status.running).toBe('boolean');
    expect(typeof status.pending).toBe('boolean');
    expect(Array.isArray(status.items)).toBe(true);
    expect(status.device).toBe('cpu');
  });
});
