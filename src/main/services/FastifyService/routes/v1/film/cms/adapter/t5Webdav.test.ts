import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock('webdav', () => ({
  createClient: mocks.createClient,
}));

import T5WebdavAdapter from './t5Webdav';

describe('t5Webdav adapter', () => {
  const SERVER = 'http://192.168.1.100:5244/dav';

  const fakeClient = () => ({
    getDirectoryContents: vi.fn(),
    search: vi.fn(),
    stat: vi.fn(),
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const createAdapter = (ext: string): T5WebdavAdapter => new T5WebdavAdapter({ ext } as any);

  it('init 创建 webdav 客户端', async () => {
    const client = fakeClient();
    mocks.createClient.mockReturnValue(client);

    const adapter = createAdapter(JSON.stringify({ server: SERVER, username: 'u', password: 'p' }));
    await adapter.init();

    expect(mocks.createClient).toHaveBeenCalledWith(SERVER, expect.objectContaining({ username: 'u', password: 'p' }));
  });

  it('init 对非法服务器地址抛错', async () => {
    const adapter = createAdapter(JSON.stringify({ server: 'ftp://invalid' }));
    await expect(adapter.init()).rejects.toThrow('Invalid WebDAV server url');
  });

  it('category 列出目录（文件夹与视频文件）', async () => {
    const client = fakeClient();
    client.getDirectoryContents.mockResolvedValue([
      { filename: '/movies', type: 'directory' },
      { filename: '/avatar.mkv', type: 'file' },
      { filename: '/readme.txt', type: 'file' },
    ]);
    mocks.createClient.mockReturnValue(client);

    const adapter = createAdapter(JSON.stringify({ server: SERVER }));
    await adapter.init();

    const resp = await adapter.category({ tid: '/', page: 1 });
    const names = resp.list.map((item) => item.vod_name).sort();
    expect(names).toEqual(['avatar.mkv', 'movies']);
    expect(resp.list.find((i) => i.vod_name === 'movies')?.vod_tag).toBe('folder');
    expect(resp.list.find((i) => i.vod_name === 'avatar.mkv')?.vod_tag).toBe('file');
  });

  it('detail 返回带鉴权的播放地址', async () => {
    const client = fakeClient();
    client.stat.mockResolvedValue({ type: 'file', size: 123456789 });
    mocks.createClient.mockReturnValue(client);

    const adapter = createAdapter(JSON.stringify({ server: SERVER, username: 'user', password: 'pass' }));
    await adapter.init();

    const detail = await adapter.detail({ ids: '/avatar.mkv' });
    expect(detail.list).toHaveLength(1);

    const vod = detail.list[0];
    expect(vod.vod_play_from).toBe('WebDAV');
    expect(vod.vod_play_url).toContain('/v1/file/stream?url=');
    expect(vod.vod_play_url).toContain(encodeURIComponent(`${SERVER}/avatar.mkv`));
    // URLSearchParams 将空格编码为 +，Basic dXNlcjpwYXNz = base64("user:pass")
    expect(vod.vod_play_url).toContain('authorization=Basic+dXNlcjpwYXNz');
  });

  it('search 使用 webdav search 接口', async () => {
    const client = fakeClient();
    client.search.mockResolvedValue({ truncated: false, results: [{ filename: '/movies/avatar.mkv', type: 'file' }] });
    mocks.createClient.mockReturnValue(client);

    const adapter = createAdapter(JSON.stringify({ server: SERVER }));
    await adapter.init();

    const resp = await adapter.search({ wd: 'avatar', page: 1 });
    expect(client.search).toHaveBeenCalledWith('/', { details: false });
    expect(resp.list).toHaveLength(1);
    expect(resp.list[0].vod_name).toBe('avatar.mkv');
  });

  it('search 不支持时回退为目录遍历', async () => {
    const client = fakeClient();
    client.search.mockRejectedValue(new Error('SEARCH not supported'));
    client.getDirectoryContents.mockResolvedValue([
      { filename: '/avatar.mkv', type: 'file' },
      { filename: '/other.mp4', type: 'file' },
    ]);
    mocks.createClient.mockReturnValue(client);

    const adapter = createAdapter(JSON.stringify({ server: SERVER }));
    await adapter.init();

    const resp = await adapter.search({ wd: 'avatar', page: 1 });
    expect(resp.list).toHaveLength(1);
    expect(resp.list[0].vod_name).toBe('avatar.mkv');
  });

  it('play 直接透传播放地址', async () => {
    const adapter = createAdapter(JSON.stringify({ server: SERVER }));
    await adapter.init();

    const play = await adapter.play({ flag: '', play: 'http://127.0.0.1:9978/v1/file/stream?url=x' });
    expect(play).toEqual({ parse: 0, url: 'http://127.0.0.1:9978/v1/file/stream?url=x' });
  });
});
