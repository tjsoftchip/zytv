import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addMediaSource,
  listMediaSources,
  markMediaSourceScanned,
  removeMediaSources,
  updateMediaSource,
} from './store';

/** 内存版 dbService.setting（对齐真实实现语义：无键时 getValue/get 返回 null） */
const mem = vi.hoisted(() => ({ kv: new Map<string, unknown>() }));

vi.mock('@main/services/DbService', () => ({
  dbService: {
    setting: {
      getValue: vi.fn(async (key: string) => (mem.kv.has(key) ? mem.kv.get(key) : null)),
      get: vi.fn(async (key: string) => (mem.kv.has(key) ? { key, value: mem.kv.get(key) } : null)),
      add: vi.fn(async ({ key, value }: { key: string; value: unknown }) => {
        mem.kv.set(key, value);
      }),
      update: vi.fn(async ({ key, value }: { key: string; value: unknown }) => {
        mem.kv.set(key, value);
      }),
    },
  },
}));

describe('library media source store (tbl_setting KV mediaSources)', () => {
  beforeEach(() => {
    mem.kv.clear();
  });

  it('键缺失时列表为空', async () => {
    expect(await listMediaSources()).toEqual([]);
  });

  it('新增并列出（默认启用、无扫描时间）', async () => {
    const added = await addMediaSource({ name: '本地电影', type: 'local', path: '/media/movies' });
    expect(added.id).toBeTruthy();
    expect(added.isActive).toBe(true);
    expect(added.lastScannedAt).toBeUndefined();

    const list = await listMediaSources();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: '本地电影', type: 'local', path: '/media/movies' });
  });

  it('isActive=false 时新增为停用', async () => {
    const added = await addMediaSource({ name: 'x', type: 'local', path: '/x', isActive: false });
    expect(added.isActive).toBe(false);
  });

  it('按 id 更新；不存在返回 null 且不新增', async () => {
    const a = await addMediaSource({ name: 'A', type: 'local', path: '/a' });
    await addMediaSource({ name: 'B', type: 'local', path: '/b' });

    const updated = await updateMediaSource(a.id, { name: 'A2', path: '/a2', isActive: false });
    expect(updated).toMatchObject({ id: a.id, name: 'A2', path: '/a2', isActive: false });

    expect(await updateMediaSource('nope', { name: 'z' })).toBeNull();
    expect(await listMediaSources()).toHaveLength(2);
  });

  it('markMediaSourceScanned 回写 lastScannedAt；未知 id 静默', async () => {
    const a = await addMediaSource({ name: 'A', type: 'local', path: '/a' });
    await markMediaSourceScanned(a.id);
    const list = await listMediaSources();
    expect(list[0]?.lastScannedAt).toBeGreaterThan(0);

    await expect(markMediaSourceScanned('nope')).resolves.toBeUndefined();
  });

  it('删除选中与清空全部；删除不存在的返回 0', async () => {
    const a = await addMediaSource({ name: 'A', type: 'local', path: '/a' });
    const b = await addMediaSource({ name: 'B', type: 'local', path: '/b' });

    expect(await removeMediaSources([a.id])).toBe(1);
    expect((await listMediaSources()).map((s) => s.id)).toEqual([b.id]);

    expect(await removeMediaSources([])).toBe(1);
    expect(await listMediaSources()).toEqual([]);

    expect(await removeMediaSources(['ghost'])).toBe(0);
  });
});
