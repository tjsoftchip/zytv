import { describe, expect, it } from 'vitest';

import {
  dirNameOf,
  episodeStemOf,
  isEpisodeFile,
  naturalCompare,
  parseFileName,
  stripTrailingEpisodeNo,
} from './parse';

describe('parseFileName', () => {
  it('解析中文片名 + 全角括号年份', () => {
    const r = parseFileName('/media/阿凡达 (2009).mkv');
    expect(r).toMatchObject({ name: '阿凡达', year: 2009 });
  });

  it('解析 点分 片名.年份 并剥离去后缀标记', () => {
    const r = parseFileName('/m/Avatar.2009.1080p.BluRay.x264.mkv');
    expect(r).toMatchObject({ name: 'Avatar', year: 2009 });
  });

  it('剥离去 SxxExx 集标记与质量标签', () => {
    const r = parseFileName('/m/Show.S01E01.720p.WEB-DL.mkv');
    expect(r.name).toBe('Show');
    expect(r.year).toBeUndefined();
  });

  it('无年份的普通片名原样保留', () => {
    const r = parseFileName('/m/My Movie.mp4');
    expect(r.name).toBe('My Movie');
    expect(r.year).toBeUndefined();
  });
});

describe('isEpisodeFile', () => {
  it('识别 SxxExx', () => expect(isEpisodeFile('Show.S01E02.mkv')).toBe(true));
  it('识别 第x集', () => expect(isEpisodeFile('剧名.第3集.mp4')).toBe(true));
  it('识别 EPxx', () => expect(isEpisodeFile('Show.EP04.mkv')).toBe(true));
  it('普通电影不判定为剧集', () => expect(isEpisodeFile('Movie.Title.2019.1080p.mkv')).toBe(false));
});

describe('episodeStemOf', () => {
  it('同季不同集共享主干', () => {
    expect(episodeStemOf('/m/剧名.S01E01.mkv')).toBe(episodeStemOf('/m/剧名.S01E02.mkv'));
  });
  it('中文第x集共享主干', () => {
    expect(episodeStemOf('/m/剧名.第1集.mp4')).toBe(episodeStemOf('/m/剧名.第2集.mp4'));
  });
  it('尾部纯数字集号共享主干（无标准标记兜底）', () => {
    expect(episodeStemOf('/m/Show 01.mkv')).toBe(episodeStemOf('/m/Show 02.mkv'));
  });
  it('小写归一', () => {
    expect(episodeStemOf('/m/THE.SHOW.S01E01.mkv')).toBe('the show');
  });
});

describe('stripTrailingEpisodeNo', () => {
  it('剥离去尾部纯数字', () => expect(stripTrailingEpisodeNo('Show 01')).toBe('Show'));
  it('剥离去尾部 e+数字', () => expect(stripTrailingEpisodeNo('Show e01')).toBe('Show'));
  it('剥离去尾部年份样数字（4 位）', () => expect(stripTrailingEpisodeNo('Show 1994')).toBe('Show'));
  it('保留中部数字', () => expect(stripTrailingEpisodeNo('Star 4 Show')).toBe('Star 4 Show'));
});

describe('naturalCompare', () => {
  it('按数字自然排序（E02 < E10）', () => {
    const files = ['/m/Show.S01E10.mkv', '/m/Show.S01E02.mkv', '/m/Show.S01E1.mkv'];
    expect([...files].sort(naturalCompare)).toEqual(['/m/Show.S01E1.mkv', '/m/Show.S01E02.mkv', '/m/Show.S01E10.mkv']);
  });
  it('相同文件名返回 0', () => expect(naturalCompare('a.mkv', 'a.mkv')).toBe(0));
});

describe('dirNameOf', () => {
  it('返回最后一级目录名', () => expect(dirNameOf('/media/剧集/第一季')).toBe('第一季'));
  it('容忍尾部斜杠', () => expect(dirNameOf('/a/b/')).toBe('b'));
  it('无分隔符时返回原串', () => expect(dirNameOf('root')).toBe('root'));
});
