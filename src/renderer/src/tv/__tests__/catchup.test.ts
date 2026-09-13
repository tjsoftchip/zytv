/* eslint-disable no-template-curly-in-string -- 测试断言的 playback 模板含 ${} 字面量，需保持原样 */
import { describe, expect, it } from 'vitest';

import { buildCatchupUrl, expandCatchupTemplate, parseCatchupTemplate, toCatchupStamp } from '../catchup';
import { parseM3uContent } from '../m3u';

describe('parseCatchupTemplate', () => {
  it('splits mode and source', () => {
    expect(parseCatchupTemplate('append-?playseek=${(b)yyyyMMddHHmmss}-${(e)yyyyMMddHHmmss}')).toEqual({
      mode: 'append',
      source: '?playseek=${(b)yyyyMMddHHmmss}-${(e)yyyyMMddHHmmss}',
    });
  });

  it('returns whole string as source when no dash prefix', () => {
    expect(parseCatchupTemplate('?playseek=x')).toEqual({ mode: '', source: '?playseek=x' });
  });
});

describe('toCatchupStamp', () => {
  it('formats local time as yyyyMMddHHmmss', () => {
    const d = new Date(2026, 0, 5, 9, 30, 15); // 2026-01-05 09:30:15
    expect(toCatchupStamp(d)).toBe('20260105093015');
  });
});

describe('expandCatchupTemplate', () => {
  const start = new Date(2026, 0, 5, 9, 0, 0);
  const end = new Date(2026, 0, 5, 10, 0, 0);

  it('replaces begin/end placeholders', () => {
    const out = expandCatchupTemplate('?playseek=${(b)yyyyMMddHHmmss}-${(e)yyyyMMddHHmmss}', start, end);
    expect(out).toBe('?playseek=20260105090000-20260105100000');
  });

  it('replaces placeholders in playbackbegin/end form', () => {
    const out = expandCatchupTemplate(
      '?playbackbegin=${(b)yyyyMMddHHmmss}&playbackend=${(e)yyyyMMddHHmmss}',
      start,
      end,
    );
    expect(out).toBe('?playbackbegin=20260105090000&playbackend=20260105100000');
  });

  it('leaves template untouched when no placeholder matched', () => {
    const out = expandCatchupTemplate('?foo=1', start, end);
    expect(out).toBe('?foo=1');
  });
});

describe('buildCatchupUrl', () => {
  const start = new Date(2026, 0, 5, 9, 0, 0);
  const end = new Date(2026, 0, 5, 10, 0, 0);
  const api = 'http://x/PLTV/123/index.m3u8';

  it('builds url by appending expanded template with ?', () => {
    const url = buildCatchupUrl(api, 'append-?playseek=${(b)yyyyMMddHHmmss}-${(e)yyyyMMddHHmmss}', start, end);
    expect(url).toBe('http://x/PLTV/123/index.m3u8?playseek=20260105090000-20260105100000');
  });

  it('keeps & separator when template starts with &', () => {
    const url = buildCatchupUrl(api, 'append-&playseek=${(b)yyyyMMddHHmmss}', start, end);
    expect(url).toBe('http://x/PLTV/123/index.m3u8&playseek=20260105090000');
  });

  it('returns empty when no playback or api', () => {
    expect(buildCatchupUrl('', 'append-?x=${(b)yyyyMMddHHmmss}', start, end)).toBe('');
    expect(buildCatchupUrl(api, '', start, end)).toBe('');
  });

  it('returns empty when template has no placeholder (not catchup-capable)', () => {
    expect(buildCatchupUrl(api, 'append-?foo=1', start, end)).toBe('');
  });
});

describe('parseM3uContent playback', () => {
  it('parses catchup-source into playback template', () => {
    const m3u = [
      '#EXTM3U',
      '#EXTINF:-1 catchup="append" catchup-source="?playseek=${(b)yyyyMMddHHmmss}-${(e)yyyyMMddHHmmss}",CCTV1',
      'http://x/PLTV/1/index.m3u8',
    ].join('\n');
    const ch = parseM3uContent(m3u);
    expect(ch[0]?.playback).toBe('append-?playseek=${(b)yyyyMMddHHmmss}-${(e)yyyyMMddHHmmss}');
  });

  it('auto-detects PLTV/TVOD URLs', () => {
    const m3u = ['#EXTM3U', '#EXTINF:-1,CCTV1', 'http://x/TVOD/1/index.m3u8'].join('\n');
    const ch = parseM3uContent(m3u);
    expect(ch[0]?.playback).toBe('append-?playseek=${(b)yyyyMMddHHmmss}-${(e)yyyyMMddHHmmss}');
  });

  it('leaves playback empty for plain URLs', () => {
    const m3u = ['#EXTM3U', '#EXTINF:-1,CCTV1', 'rtp://225.1.1.1:1234'].join('\n');
    const ch = parseM3uContent(m3u);
    expect(ch[0]?.playback).toBe('');
  });
});
