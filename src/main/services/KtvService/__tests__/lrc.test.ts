import { describe, expect, it } from 'vitest';

import { parseLrc } from '../lrc';
import { buildLrcTranscript } from '../LyricsService';

describe('parseLrc - standard LRC', () => {
  it('parses line-level timestamps into single-word segments', () => {
    const lrc = `[00:12.00]First line
[00:15.50]Second line`;

    const { segments } = parseLrc(lrc);
    expect(segments).toHaveLength(2);

    expect(segments[0]).toMatchObject({
      text: 'First line',
      start: 12,
      end: 15.5,
    });
    // 行级行产生一个横跨整行的 word
    expect(segments[0].words).toEqual([{ word: 'First line', start: 12, end: 15.5 }]);

    // 最后一段无下一行边界，用 4s 兜底
    expect(segments[1]).toMatchObject({
      text: 'Second line',
      start: 15.5,
      end: 19.5,
    });
  });

  it('supports mm:ss, mm:ss.xxx and mm:ss:xx timestamp formats', () => {
    const lrc = `[00:12]plain
[00:13.500]millis
[00:14:25]colon-fraction`;

    const { segments } = parseLrc(lrc);
    expect(segments[0].start).toBe(12);
    expect(segments[1].start).toBeCloseTo(13.5, 5);
    expect(segments[2].start).toBeCloseTo(14.25, 5);
  });

  it('applies [offset:+/-ms] globally', () => {
    const lrc = `[offset:+500]
[00:12.00]shifted`;

    const { segments } = parseLrc(lrc);
    expect(segments[0].start).toBeCloseTo(12.5, 5);
  });

  it('treats empty timestamped lines as highlight breaks', () => {
    const lrc = `[00:10.00]line one
[00:13.00]
[00:15.00]line two`;

    const { segments } = parseLrc(lrc);
    // 空行不产生段
    expect(segments).toHaveLength(2);
    // line one 的结束边界是最近的 break（13.0），早于下一行（15.0）
    expect(segments[0].end).toBe(13);
  });
});

describe('parseLrc - enhanced LRC (word-level)', () => {
  it('parses <mm:ss.xx> word tokens with exact timings', () => {
    const lrc = `[00:12.00]<00:12.00>I <00:12.30>see <00:12.60>trees`;

    const { segments } = parseLrc(lrc);
    expect(segments).toHaveLength(1);
    expect(segments[0].text).toBe('I see trees');
    expect(segments[0].words).toEqual([
      { word: 'I', start: 12, end: 12.3 },
      { word: 'see', start: 12.3, end: 12.6 },
      { word: 'trees', start: 12.6, end: 16 }, // 尾词以段结束兜底
    ]);
  });

  it('strips word tags for display text but keeps per-word timing', () => {
    const lrc = `[00:00.00]<00:00.00>你 <00:00.50>好 <00:01.00>世 界`;

    const { segments } = parseLrc(lrc);
    expect(segments[0].text).toBe('你 好 世 界');
    expect(segments[0].words.map((w) => w.word)).toEqual(['你', '好', '世 界']);
  });
});

describe('parseLrc - errors', () => {
  it('throws when no timestamped lyric lines are found', () => {
    expect(() => parseLrc('no timestamps here')).toThrow('No timestamped lyric lines');
    expect(() => parseLrc('[ar:Someone]')).toThrow('No timestamped lyric lines');
  });
});

describe('buildLrcTranscript', () => {
  it('builds transcript shape matching upstream', () => {
    const { segments } = parseLrc(`[00:12.00]<00:12.00>A <00:12.30>B`);

    const transcript = buildLrcTranscript(segments, {
      language: null,
      key: 'C',
      tempo: 1.0,
      noStems: false,
    });

    expect(transcript).toEqual({
      language: null,
      source: 'lrc',
      key: 'C',
      tempo: 1.0,
      no_stems: false,
      segments: [
        {
          text: 'A B',
          start: 12,
          end: 16,
          words: [
            { word: 'A', start: 12, end: 12.3 },
            { word: 'B', start: 12.3, end: 16 },
          ],
        },
      ],
    });
  });
});
