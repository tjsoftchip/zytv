import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AUDIO_EXTENSIONS, computeFileHash, scanDirectory } from '../SongScanner';

// main.setup.ts 全局 mock 了 node:os / node:fs（缺 tmpdir/mkdtemp 等），
// 这里用真实实现覆盖，恢复文件系统操作
vi.mock('node:os', async () => {
  const actual = await vi.importActual('node:os');
  return { ...actual };
});
vi.mock('node:fs', async () => {
  const actual = await vi.importActual('node:fs');
  return actual;
});

// ffmpeg 不可用时回退到文件名元数据，这里 mock getInfo 返回 null 模拟未初始化
vi.mock('@main/services/FFmpegService', () => ({
  ffmpegService: {
    getInfo: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('@main/utils/file', () => ({
  pathExist: vi.fn().mockResolvedValue(true),
}));

describe('songScanner', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ktv-scan-'));
  });

  afterEach(async () => {
    const { rm } = await import('node:fs/promises');
    await rm(dir, { recursive: true, force: true });
  });

  it('computes stable blake3 hash (hex)', async () => {
    const filePath = join(dir, 'a.mp3');
    await writeFile(filePath, 'hello ktv');

    const h1 = await computeFileHash(filePath);
    const h2 = await computeFileHash(filePath);
    expect(h1).toMatch(/^[0-9a-f]{32}$/); // blake3 16 字节 hex
    expect(h1).toBe(h2);
  });

  it('scans supported audio files and skips others', async () => {
    await writeFile(join(dir, 'song1.mp3'), 'audio data 1');
    await writeFile(join(dir, 'song2.flac'), 'audio data 2');
    await writeFile(join(dir, 'notes.txt'), 'not media');

    const result = await scanDirectory(dir);
    expect(result.songs).toHaveLength(2);
    expect(result.errors).toHaveLength(0);

    const paths = result.songs.map((s) => s.path.split(/[\\/]/).pop());
    expect(paths).toContain('song1.mp3');
    expect(paths).toContain('song2.flac');
    expect(paths).not.toContain('notes.txt');
  });

  it('scans nested subdirectories and skips hidden/system dirs', async () => {
    await writeFile(join(dir, 'top.mp3'), 'audio top');
    const sub = join(dir, 'sub');
    const { mkdir } = await import('node:fs/promises');
    await mkdir(sub);
    await writeFile(join(sub, 'nested.ogg'), 'audio nested');
    await mkdir(join(dir, '.hidden'));
    await writeFile(join(dir, '.hidden', 'hidden.mp3'), 'audio hidden');

    const result = await scanDirectory(dir);
    const paths = result.songs.map((s) => s.path.split(/[\\/]/).pop());
    expect(paths).toContain('top.mp3');
    expect(paths).toContain('nested.ogg');
    expect(paths).not.toContain('hidden.mp3');
  });

  it('falls back to filename when metadata missing', async () => {
    await writeFile(join(dir, 'My Favorite Song.mp3'), 'audio');
    const result = await scanDirectory(dir);
    expect(result.songs[0].title).toBe('My Favorite Song');
    expect(result.songs[0].artist).toBe('Unknown Artist');
    expect(result.songs[0].durationSecs).toBe(0);
  });

  it('returns error when directory missing', async () => {
    const { pathExist } = await import('@main/utils/file');
    (pathExist as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);

    const result = await scanDirectory(join(dir, 'nope'));
    expect(result.songs).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('audio extensions cover upstream formats', () => {
    for (const ext of ['.mp3', '.flac', '.ogg', '.opus', '.wav', '.m4a', '.aac', '.wma']) {
      expect(AUDIO_EXTENSIONS).toContain(ext);
    }
  });
});
