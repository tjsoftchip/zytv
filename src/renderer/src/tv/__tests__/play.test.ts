import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolvePlayUrl } from '../play';

vi.mock('@/api/film', () => ({
  fetchCmsPlay: vi.fn(),
  fetchCmsProxy: vi.fn(),
}));
vi.mock('@/api/parse', () => ({
  fetchAnalyzeActive: vi.fn(),
  fetchParse: vi.fn(),
}));
vi.mock('@/api/proxy', () => ({
  setProxy: vi.fn(),
}));
vi.mock('@/api/system', () => ({
  cdpSnifferMedia: vi.fn(),
}));

const mockCheckMediaType = vi.hoisted(() => vi.fn());
vi.mock('@/components/multi-player', () => ({
  mediaUtils: { checkMediaType: mockCheckMediaType },
}));

import { fetchCmsPlay, fetchCmsProxy } from '@/api/film';
import { fetchAnalyzeActive, fetchParse } from '@/api/parse';
import { setProxy } from '@/api/proxy';
import { cdpSnifferMedia } from '@/api/system';

const mockedCmsPlay = vi.mocked(fetchCmsPlay);
const mockedCmsProxy = vi.mocked(fetchCmsProxy);
const mockedAnalyzeActive = vi.mocked(fetchAnalyzeActive);
const mockedFetchParse = vi.mocked(fetchParse);
const mockedSetProxy = vi.mocked(setProxy);
const mockedSniffer = vi.mocked(cdpSnifferMedia);

beforeEach(() => {
  vi.clearAllMocks();
  mockCheckMediaType.mockResolvedValue('unknown');
});

describe('tv resolvePlayUrl', () => {
  it('uuid 为空（直播/解析模式）时直接返回 play 地址，不请求 cms/play', async () => {
    const resolved = await resolvePlayUrl('', '', 'http://example.com/live.m3u8');

    expect(resolved.url).toBe('http://example.com/live.m3u8');
    expect(mockedCmsPlay).not.toHaveBeenCalled();
  });

  it('ffm3u8 直链：parse=0 且媒体类型可识别时直接返回，不走解析与嗅探', async () => {
    mockedCmsPlay.mockResolvedValue({ url: 'http://cdn.example.com/1.m3u8', parse: 0, jx: 0, headers: {} });
    mockCheckMediaType.mockResolvedValue('m3u8');

    const resolved = await resolvePlayUrl('uuid-1', 'ffm3u8', '1-1$$$http://origin.example.com/1');

    expect(resolved).toEqual({
      url: 'http://cdn.example.com/1.m3u8',
      headers: {},
      isParse: false,
    });
    expect(mockedAnalyzeActive).not.toHaveBeenCalled();
    expect(mockedSniffer).not.toHaveBeenCalled();
  });

  it('数据通道：resp.url 为网页（不可播）时应降级到嗅探层提取真实流，并携带 script 配置', async () => {
    mockedCmsPlay.mockResolvedValue({
      url: 'http://page.example.com/play/123',
      parse: 1,
      jx: 0,
      headers: { Referer: 'http://page.example.com' },
      script: { customRegex: 'https?://.*\\.m3u8' },
    });
    // 网页地址不可播；嗅探结果可播
    mockCheckMediaType.mockImplementation(async (url: string) =>
      url.includes('real.example.com') ? 'm3u8' : 'unknown',
    );
    mockedSniffer.mockResolvedValue({ url: 'http://real.example.com/video.m3u8' });

    const resolved = await resolvePlayUrl('uuid-2', 'feifan', '1-1$$$http://origin.example.com/1');

    expect(resolved.url).toBe('http://real.example.com/video.m3u8');
    expect(resolved.headers).toEqual({ Referer: 'http://page.example.com' });
    expect(mockedSniffer).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://page.example.com/play/123',
        options: expect.objectContaining({ customRegex: 'https?://.*\\.m3u8' }),
      }),
    );
  });

  it('pROXY_API 包装地址：直连前先经 cms/proxy 取回内容并注册本地代理', async () => {
    const proxyUrl = 'http://127.0.0.1:9978/proxy?url=http%3A%2F%2Fup.example.com%2Fa.m3u8&do=py';
    mockedCmsPlay.mockResolvedValue({ url: proxyUrl, parse: 0, jx: 0, headers: {} });
    mockedCmsProxy.mockResolvedValue(['200', 'application/vnd.apple.mpegurl', '#EXTM3U', {}, false] as any);
    mockCheckMediaType.mockResolvedValue('m3u8');

    const resolved = await resolvePlayUrl('uuid-3', 'feifan', '1-1$$$http://origin.example.com/1');

    expect(mockedCmsProxy).toHaveBeenCalledWith(
      expect.objectContaining({ uuid: 'uuid-3', url: 'http://up.example.com/a.m3u8', do: 'py' }),
    );
    expect(mockedSetProxy).toHaveBeenCalledWith({
      url: 'http://up.example.com/a.m3u8',
      text: ['200', 'application/vnd.apple.mpegurl', '#EXTM3U', {}, false],
    });
    expect(resolved.url).toBe(proxyUrl);
  });

  it('jx=1 且 resp.url 为空：按 flag 过滤解析线路并优先默认线路，解析成功标记 isParse', async () => {
    mockedCmsPlay.mockResolvedValue({ url: '', parse: 0, jx: 1, headers: {} });
    mockedAnalyzeActive.mockResolvedValue({
      default: { id: 'a-default' },
      list: [
        { id: 'a-other', flag: ['qq'] },
        { id: 'a-matched', flag: ['feifan'] },
      ],
    } as any);
    mockedFetchParse.mockResolvedValue({ url: 'http://parsed.example.com/1.m3u8' } as any);
    mockCheckMediaType.mockImplementation(async (url: string) =>
      url.includes('parsed.example.com') ? 'm3u8' : 'unknown',
    );

    const resolved = await resolvePlayUrl('uuid-4', 'feifan', '1-1$$$http://origin.example.com/1');

    expect(mockedFetchParse).toHaveBeenCalledWith({ id: 'a-matched', url: '1-1$$$http://origin.example.com/1' });
    expect(resolved.url).toBe('http://parsed.example.com/1.m3u8');
    expect(resolved.isParse).toBe(true);
  });

  it('四层全部失败时返回空 url', async () => {
    mockedCmsPlay.mockResolvedValue({ url: '', parse: 0, jx: 0, headers: {} });
    mockedAnalyzeActive.mockResolvedValue({ default: undefined, list: [] } as any);

    const resolved = await resolvePlayUrl('uuid-5', 'feifan', 'not-http-link');

    expect(resolved).toEqual({ url: '', headers: {}, isParse: false });
  });
});
