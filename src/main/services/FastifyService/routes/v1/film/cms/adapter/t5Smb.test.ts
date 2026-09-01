import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  SMB2: vi.fn(),
}));

vi.mock('@marsaud/smb2', () => ({
  default: mocks.SMB2,
}));

import T5SmbAdapter from './t5Smb';

describe('t5Smb adapter', () => {
  const fakeClient = () => ({
    readdir: vi.fn(),
    stat: vi.fn(),
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const createAdapter = (ext: string): T5SmbAdapter => new T5SmbAdapter({ ext } as any);

  it('init 创建 SMB 客户端', async () => {
    mocks.SMB2.mockReturnValue(fakeClient());

    const adapter = createAdapter(
      JSON.stringify({ server: '192.168.1.100', share: 'videos', username: 'u', password: 'p' }),
    );
    await adapter.init();

    expect(mocks.SMB2).toHaveBeenCalledWith({
      share: '\\\\192.168.1.100\\videos',
      username: 'u',
      password: 'p',
      domain: '',
    });
  });

  it('init 对非法服务器配置抛错', async () => {
    const adapter = createAdapter(JSON.stringify({ server: '', share: '' }));
    await expect(adapter.init()).rejects.toThrow('Invalid SMB server or share');
  });

  it('category 列出目录（文件夹与视频文件）', async () => {
    const client = fakeClient();
    client.readdir.mockResolvedValue([
      { name: 'movies', isDirectory: () => true },
      { name: 'avatar.mkv', isDirectory: () => false },
      { name: 'readme.txt', isDirectory: () => false },
    ]);
    mocks.SMB2.mockReturnValue(client);

    const adapter = createAdapter(JSON.stringify({ server: '192.168.1.100', share: 'videos' }));
    await adapter.init();

    const resp = await adapter.category({ tid: '\\', page: 1 });
    const names = resp.list.map((item) => item.vod_name).sort();
    expect(names).toEqual(['avatar.mkv', 'movies']);
    expect(resp.list.find((i) => i.vod_name === 'movies')?.vod_tag).toBe('folder');
    expect(resp.list.find((i) => i.vod_name === 'avatar.mkv')?.vod_tag).toBe('file');
  });

  it('detail 返回带鉴权 SMB 流地址', async () => {
    const client = fakeClient();
    client.stat.mockResolvedValue({ isDirectory: () => false });
    mocks.SMB2.mockReturnValue(client);

    const adapter = createAdapter(JSON.stringify({ server: '192.168.1.100', share: 'videos' }));
    await adapter.init();

    const detail = await adapter.detail({ ids: '\\avatar.mkv' });
    expect(detail.list).toHaveLength(1);

    const vod = detail.list[0];
    expect(vod.vod_play_from).toBe('SMB');
    expect(vod.vod_play_url).toContain('/v1/file/stream?smb=');
    expect(vod.vod_play_url).toContain('smbPath=');
  });

  it('search 递归匹配文件名', async () => {
    const client = fakeClient();
    client.readdir.mockResolvedValueOnce([
      { name: 'movies', isDirectory: () => true },
      { name: 'avatar.mkv', isDirectory: () => false },
    ]);
    client.readdir.mockResolvedValueOnce([
      { name: 'avatar2.mkv', isDirectory: () => false },
      { name: 'other.mp4', isDirectory: () => false },
    ]);
    mocks.SMB2.mockReturnValue(client);

    const adapter = createAdapter(JSON.stringify({ server: '192.168.1.100', share: 'videos' }));
    await adapter.init();

    const resp = await adapter.search({ wd: 'avatar', page: 1 });
    const names = resp.list.map((item) => item.vod_name).sort();
    expect(names).toEqual(['avatar.mkv', 'avatar2.mkv']);
  });

  it('play 直接透传播放地址', async () => {
    const adapter = createAdapter(JSON.stringify({ server: '192.168.1.100', share: 'videos' }));
    await adapter.init();

    const play = await adapter.play({ flag: '', play: 'http://127.0.0.1:9978/v1/file/stream?smb=x' });
    expect(play).toEqual({ parse: 0, url: 'http://127.0.0.1:9978/v1/file/stream?smb=x' });
  });

  it('home 返回共享名作为分类', async () => {
    mocks.SMB2.mockReturnValue(fakeClient());

    const adapter = createAdapter(JSON.stringify({ server: '192.168.1.100', share: 'videos' }));
    await adapter.init();

    const home = await adapter.home();
    expect(home.class).toHaveLength(1);
    expect(home.class[0].type_name).toBe('videos');
  });
});
