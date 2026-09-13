import { describe, expect, it } from 'vitest';

import { buildMpvArgs } from '../index';

describe('buildMpvArgs', () => {
  it('包含基础参数：ipc server / keep-open / 网络超时与缓存', () => {
    const args = buildMpvArgs('https://example.com/a.m3u8', undefined, {}, '/tmp/zyfun-mpv-test.sock');
    expect(args).toContain('--no-terminal');
    expect(args).toContain('--input-ipc-server=/tmp/zyfun-mpv-test.sock');
    expect(args).toContain('--keep-open=yes');
    expect(args).toContain('--network-timeout=15');
    expect(args).toContain('--cache=yes');
    expect(args.at(-1)).toBe('https://example.com/a.m3u8');
  });

  it('直播流 keep-open=no（断流即退出）', () => {
    const args = buildMpvArgs('http://example.com/live.m3u8', undefined, { isLive: true }, '/tmp/x.sock');
    expect(args).toContain('--keep-open=no');
  });

  it('传入 wid 时追加 --wid 与 --focus-on-open=no（内嵌不抢焦点）', () => {
    const args = buildMpvArgs('rtp://239.1.1.1:5140', undefined, { wid: 123456 }, '/tmp/x.sock');
    expect(args).toContain('--wid=123456');
    expect(args).toContain('--focus-on-open=no');
  });

  it('rtsp 源强制 TCP 传输', () => {
    const args = buildMpvArgs('rtsp://192.168.1.10/live/1', undefined, {}, '/tmp/x.sock');
    expect(args).toContain('--rtsp-transport=tcp');
  });

  it('headers 注入 --http-header-fields（含空格/引号引用安全）', () => {
    const args = buildMpvArgs(
      'https://example.com/v.mp4',
      { Referer: 'https://example.com/', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64)' },
      {},
      '/tmp/x.sock',
    );
    expect(args).toContain('--http-header-fields="Referer: https://example.com/"');
    expect(args).toContain('--http-header-fields="User-Agent: Mozilla/5.0 (X11; Linux x86_64)"');
  });

  it('过滤空 headers，不影响 URL 追加', () => {
    const args = buildMpvArgs('file:///tmp/a.mp4', { Referer: '', '': 'x' }, {}, '/tmp/x.sock');
    expect(args.filter((a) => a.startsWith('--http-header-fields='))).toHaveLength(0);
    expect(args.at(-1)).toBe('file:///tmp/a.mp4');
  });
});
