import { describe, expect, it } from 'vitest';

import { initUserApiRuntime, normalizeUserApiLyric, normalizeUserApiUrl, parseUserApiScriptInfo } from './runtime';

/** 模拟真实 lx 自定义源脚本：头部块注释 + 解构 globalThis.lx + inited 上报 + request 处理 */
const FAKE_LX_SOURCE_SCRIPT = `/*!
 * @name 测试聚合源
 * @description 契约验证用模拟源
 * @version 1.0.0
 * @author test
 */
const { EVENT_NAMES, on, send, env } = globalThis.lx;
const sources = {};
['wy', 'tx', 'kg'].forEach((p) => {
  sources[p] = { name: p, type: 'music', actions: ['musicUrl', 'lyric', 'pic'], qualitys: ['128k', '320k'] };
});
send(EVENT_NAMES.inited, { status: true, sources });
on(EVENT_NAMES.request, async ({ action, source, info }) => {
  if (action === 'musicUrl') return 'https://example.com/' + source + '.mp3';
  if (action === 'lyric') return { lyric: '[00:00.00]test lyric', tlyric: '' };
  if (action === 'pic') return 'https://example.com/pic.jpg';
  throw new Error('unknown action: ' + action);
});
`;

describe('parseUserApiScriptInfo', () => {
  it('parses header metadata', () => {
    const info = parseUserApiScriptInfo(FAKE_LX_SOURCE_SCRIPT);
    expect(info.name).toBe('测试聚合源');
    expect(info.version).toBe('1.0.0');
  });

  it('falls back to generated name when no header', () => {
    const info = parseUserApiScriptInfo('const a = 1;');
    expect(info.name).toMatch(/^user_api_/);
  });
});

describe('initUserApiRuntime', () => {
  it('reports sources from inited event (object form)', async () => {
    const runtime = await initUserApiRuntime(FAKE_LX_SOURCE_SCRIPT);
    const ids = runtime.sources.map((s) => s.source).sort();
    expect(ids).toEqual(['kg', 'tx', 'wy']);
    expect(runtime.sources[0]?.actions).toContain('musicUrl');
    expect(runtime.sources[0]?.qualitys).toContain('320k');
  });

  it('bridges musicUrl / lyric / pic actions to script handler', async () => {
    const runtime = await initUserApiRuntime(FAKE_LX_SOURCE_SCRIPT);
    const url = await runtime.bridge.request({ source: 'wy', action: 'musicUrl', info: { type: '320k' } });
    expect(url).toBe('https://example.com/wy.mp3');
    const lyric = await runtime.bridge.request({ source: 'wy', action: 'lyric', info: {} });
    expect((lyric as { lyric: string }).lyric).toContain('test lyric');
  });

  it('rejects unsupported events and actions', async () => {
    const runtime = await initUserApiRuntime(FAKE_LX_SOURCE_SCRIPT);
    await expect(runtime.bridge.request({ source: 'wy', action: 'bogus', info: {} })).rejects.toThrow('unknown action');
  });
});

describe('normalize helpers', () => {
  it('accepts http(s) url strings only', () => {
    expect(normalizeUserApiUrl('https://a.b/c.mp3')).toBe('https://a.b/c.mp3');
    expect(() => normalizeUserApiUrl('ftp://a.b')).toThrow();
    expect(() => normalizeUserApiUrl(123)).toThrow();
  });

  it('requires lyric string', () => {
    const lyric = normalizeUserApiLyric({ lyric: '[00:00.00]x', tlyric: 'trans' });
    expect(lyric.lyric).toContain('00:00');
    expect(lyric.tlyric).toBe('trans');
    expect(() => normalizeUserApiLyric({})).toThrow();
  });
});
