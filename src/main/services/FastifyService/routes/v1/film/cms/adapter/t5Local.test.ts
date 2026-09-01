import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 恢复真实 fs/os，避免 main.setup 的全局 mock 影响真实文件系统操作
vi.mock('node:fs', async (importOriginal) => ({ ...(await importOriginal()) }));
vi.mock('node:os', async (importOriginal) => ({ ...(await importOriginal()) }));

import T5LocalAdapter from './t5Local';

describe('t5Local adapter', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'zytv-t5local-'));
    mkdirSync(join(root, '电影'));
    writeFileSync(join(root, '电影', '阿凡达.mp4'), 'fake');
    writeFileSync(join(root, '电影', '说明.txt'), 'not a video');
    mkdirSync(join(root, '剧集'));
    writeFileSync(join(root, '剧集', '第一集.mkv'), 'fake');
    writeFileSync(join(root, 'readme.md'), 'not a video');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const createAdapter = (ext: string): T5LocalAdapter => new T5LocalAdapter({ ext } as any);

  it('home 返回 roots 作为分类', async () => {
    const adapter = createAdapter(JSON.stringify({ roots: [root] }));
    await adapter.init();

    const home = await adapter.home();
    expect(home.class).toHaveLength(1);
    expect(home.class[0].type_id).toBe(root);
  });

  it('category 只列出文件夹与视频文件', async () => {
    const adapter = createAdapter(JSON.stringify({ roots: [root] }));
    await adapter.init();

    const rootList = await adapter.category({ tid: root, page: 1 });
    const names = rootList.list.map((item) => item.vod_name).sort();
    // readme.md 被过滤，只剩两个文件夹
    expect(names).toEqual(['剧集', '电影']);
    expect(rootList.list.every((item) => item.vod_tag === 'folder')).toBe(true);

    const movieList = await adapter.category({ tid: join(root, '电影'), page: 1 });
    expect(movieList.list).toHaveLength(1);
    expect(movieList.list[0].vod_name).toBe('阿凡达.mp4');
    expect(movieList.list[0].vod_tag).toBe('file');
  });

  it('category 分页返回', async () => {
    const adapter = createAdapter(JSON.stringify({ roots: [root] }));
    await adapter.init();

    const page1 = await adapter.category({ tid: root, page: 1 });
    expect(page1.page).toBe(1);
    expect(page1.total).toBe(2);
    expect(page1.pagecount).toBe(1);
  });

  it('detail 返回带本地流地址的播放信息', async () => {
    const adapter = createAdapter(JSON.stringify({ roots: [root] }));
    await adapter.init();

    const target = join(root, '电影', '阿凡达.mp4');
    const detail = await adapter.detail({ ids: target });

    expect(detail.list).toHaveLength(1);
    const vod = detail.list[0];
    expect(vod.vod_name).toBe('阿凡达.mp4');
    expect(vod.vod_play_from).toBe('本地文件');
    expect(vod.vod_play_url).toContain('/v1/file/stream?path=');
    expect(vod.vod_play_url).toContain(encodeURIComponent(target));
  });

  it('detail 对不存在的文件返回空列表', async () => {
    const adapter = createAdapter(JSON.stringify({ roots: [root] }));
    await adapter.init();

    const detail = await adapter.detail({ ids: join(root, '不存在.mp4') });
    expect(detail.list).toHaveLength(0);
  });

  it('search 按文件名递归匹配', async () => {
    const adapter = createAdapter(JSON.stringify({ roots: [root] }));
    await adapter.init();

    const resp = await adapter.search({ wd: '阿凡达', page: 1 });
    expect(resp.list).toHaveLength(1);
    expect(resp.list[0].vod_name).toBe('阿凡达.mp4');
  });

  it('play 直接透传播放地址', async () => {
    const adapter = createAdapter(JSON.stringify({ roots: [root] }));
    await adapter.init();

    const play = await adapter.play({ flag: '', play: 'http://127.0.0.1:9978/v1/file/stream?path=x' });
    expect(play).toEqual({ parse: 0, url: 'http://127.0.0.1:9978/v1/file/stream?path=x' });
  });

  it('相对路径 roots 配置被忽略', async () => {
    const adapter = createAdapter(JSON.stringify({ roots: ['./relative'] }));
    await adapter.init();

    const home = await adapter.home();
    expect(home.class).toHaveLength(0);
  });
});
