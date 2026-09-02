import { describe, expect, it, vi } from 'vitest';

import type { IShiftSong } from '../ShiftService';
import {
  formatTempo,
  getAudioPaths,
  isBaseOriginalSelection,
  normalizeTempo,
  runRubberband,
  sanitizeKey,
  scaleTranscriptTimestamps,
} from '../ShiftService';

// main.setup.ts 全局 mock 了 node:os（缺 default 导出等），
// 用真实实现覆盖，恢复 os.release 等系统调用
vi.mock('node:os', async () => {
  const actual = await vi.importActual('node:os');
  return { ...actual, default: actual };
});

vi.mock('@main/utils/shell', () => ({
  execAsync: vi.fn().mockResolvedValue({ stdout: '', stderr: '' }),
}));

// AnalyzerClient → path.ts 顶层会调用 app.getAppPath()（electron mock 无此方法），
// 这里 mock 掉 @main/utils/path 避免加载真实模块
vi.mock('@main/utils/path', () => ({
  APP_KTV_PATH: '/mock/ktv',
  APP_PUBLIC_PATH: '/mock/resources',
  HOME_BIN_PATH: '/mock/bin',
}));

vi.mock('@main/utils/file', () => ({
  pathExist: vi.fn().mockResolvedValue(true),
  readFile: vi.fn().mockResolvedValue('{}'),
  saveFile: vi.fn().mockResolvedValue(true),
}));

describe('sanitizeKey', () => {
  it('keeps alnum/#/b and converts separators', () => {
    expect(sanitizeKey('C# major')).toBe('C#_major');
    expect(sanitizeKey('F#m')).toBe('F#m');
    expect(sanitizeKey('Am - B')).toBe('Am_B');
  });

  it('falls back to Unknown for empty input', () => {
    expect(sanitizeKey('   ')).toBe('Unknown');
    expect(sanitizeKey('')).toBe('Unknown');
  });
});

describe('normalizeTempo / formatTempo', () => {
  it('clamps invalid values to 1.0', () => {
    expect(normalizeTempo(0)).toBe(1.0);
    expect(normalizeTempo(-1)).toBe(1.0);
    expect(normalizeTempo(Number.NaN)).toBe(1.0);
  });

  it('rounds to 1 decimal place', () => {
    expect(normalizeTempo(1.25)).toBe(1.3);
    expect(normalizeTempo(1.2)).toBe(1.2);
  });

  it('formats as 1-decimal string', () => {
    expect(formatTempo(1.0)).toBe('1.0');
    expect(formatTempo(1.25)).toBe('1.3');
  });
});

describe('isBaseOriginalSelection', () => {
  const song: IShiftSong = {
    hash: 'h',
    path: '/orig.mp3',
    key: 'C',
    overrideKey: null,
    tempo: 1.0,
    keyOffset: 0,
    noStems: false,
  };

  it('true only when overrideKey null + key matches + tempo 1.0', () => {
    expect(isBaseOriginalSelection(song, 'C', 1.0)).toBe(true);
    expect(isBaseOriginalSelection(song, 'D', 1.0)).toBe(false);
    expect(isBaseOriginalSelection(song, 'C', 1.2)).toBe(false);
    expect(isBaseOriginalSelection({ ...song, overrideKey: 'D' }, 'C', 1.0)).toBe(false);
  });
});

describe('scaleTranscriptTimestamps', () => {
  it('scales segment and word timestamps by factor', () => {
    const transcript = {
      language: null,
      source: 'whisperx',
      key: 'C',
      tempo: 1.0,
      no_stems: false,
      segments: [
        {
          text: 'hello',
          start: 10,
          end: 12,
          words: [
            { word: 'hel', start: 10, end: 11 },
            { word: 'lo', start: 11, end: 12 },
          ],
        },
      ],
    };

    const scaled = scaleTranscriptTimestamps(transcript, 0.5);
    expect(scaled.segments[0].start).toBe(5);
    expect(scaled.segments[0].end).toBe(6);
    expect(scaled.segments[0].words[0].start).toBe(5);
    expect(scaled.segments[0].words[0].end).toBe(5.5);
    expect(scaled.segments[0].words[1].start).toBe(5.5);
  });

  it('leaves key unchanged and keeps metadata', () => {
    const transcript = {
      language: 'zh',
      source: 'lrc',
      key: 'C',
      tempo: 1.0,
      no_stems: true,
      segments: [{ text: 'x', start: 1, end: 2, words: [{ word: 'x', start: 1, end: 2 }] }],
    };
    const scaled = scaleTranscriptTimestamps(transcript, 2);
    expect(scaled.key).toBe('C');
    expect(scaled.language).toBe('zh');
    expect(scaled.source).toBe('lrc');
  });
});

describe('runRubberband', () => {
  it('invokes execAsync with rubberband filter args', async () => {
    const { execAsync } = await import('@main/utils/shell');
    await runRubberband('/in.mp3', '/out.mp3', 1.0, 1.2);

    const cmd = (execAsync as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    expect(cmd).toContain('rubberband=pitch=1:tempo=1.2');
    expect(cmd).toContain('-c:a libmp3lame');
    expect(cmd).toContain('"/out.mp3"');
  });
});

describe('getAudioPaths', () => {
  const song: IShiftSong = {
    hash: 'abc',
    path: '/orig.mp3',
    key: 'C',
    overrideKey: null,
    tempo: 1.0,
    keyOffset: 0,
    noStems: false,
  };

  it('returns variant paths when key+tempo variant exists', async () => {
    const paths = await getAudioPaths(song, '/cache');
    expect(paths.instrumental).toBe('/cache/abc_instrumental_C_1.0.mp3');
    expect(paths.vocals).toBe('/cache/abc_vocals_C_1.0.mp3');
    expect(paths.transcript).toBe('/cache/abc_transcript.json');
  });

  it('falls back to legacy paths', async () => {
    const { pathExist } = await import('@main/utils/file');
    (pathExist as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);
    const paths = await getAudioPaths(song, '/cache');
    expect(paths.instrumental).toBe('/cache/abc_instrumental.mp3');
    expect(paths.vocals).toBe('/cache/abc_vocals.mp3');
  });

  it('no_stems returns original without stems', async () => {
    const paths = await getAudioPaths({ ...song, noStems: true, path: '/orig.mp3' } as IShiftSong, '/cache');
    expect(paths.vocals).toBeNull();
    expect(paths.instrumental).toBeNull();
    expect(paths.original).toBe('/orig.mp3');
  });
});
