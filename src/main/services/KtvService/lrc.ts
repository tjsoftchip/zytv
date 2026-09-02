/**
 * LRC / 增强 LRC 解析器 —— 移植自 Nightingale `app-core/src/lrc.rs`（逐行等价）。
 *
 * 标准 LRC：  `[00:12.00]First line of lyrics`
 * 增强 LRC：  `[00:12.00]<00:12.00>I <00:12.30>see <00:12.60>trees`
 *
 * 词级行产生每个 `<mm:ss.xx>` 标签一个精确时间戳的 token；
 * 行级行产生横跨整行的一个 token，渲染层按整行高亮。
 */

/** 最后一段无法由下一行推导结束时间时的兜底时长（秒） */
const LAST_SEGMENT_SECS = 4.0;

export interface IKtvLrcWord {
  word: string;
  start: number;
  end: number;
}

export interface IKtvLrcSegment {
  text: string;
  start: number;
  end: number;
  words: IKtvLrcWord[];
}

export interface IKtvParsedLrc {
  segments: IKtvLrcSegment[];
}

/** 解析出带开始时间与文本的中间条目，段结束时间稍后解析 */
interface IRawEntry {
  start: number;
  text: string;
  /** 增强行（从 `<...>` 标签解析出的词 token） */
  word_tokens: Array<[number, string]> | null;
}

/**
 * 将十进制数字字符串解析为小数（如 "45" -> 0.45）。
 */
function parseFraction(frac: string): number | null {
  if (!frac) return 0;
  if (!/^\d+$/.test(frac)) return null;
  const n = Number(frac);
  if (Number.isNaN(n)) return null;
  return n / 10 ** frac.length;
}

/**
 * 解析 `mm:ss.xx`、`mm:ss`、`mm:ss.xxx` 或 `mm:ss:xx` 形式的时间戳为秒。
 */
function parseTimestamp(body: string): number | null {
  const trimmed = body.trim();
  const firstColon = trimmed.indexOf(':');
  if (firstColon < 0) return null;
  const minutes = Number(trimmed.slice(0, firstColon).trim());
  if (Number.isNaN(minutes)) return null;
  const rest = trimmed.slice(firstColon + 1);

  const seconds = (() => {
    const secondColon = rest.indexOf(':');
    if (secondColon >= 0) {
      // `mm:ss:xx` 冒号小数形式
      const ss = Number(rest.slice(0, secondColon).trim());
      if (Number.isNaN(ss)) return null;
      const frac = parseFraction(rest.slice(secondColon + 1).trim());
      if (frac === null) return null;
      return ss + frac;
    }
    const ss = Number(rest.trim());
    if (Number.isNaN(ss)) return null;
    return ss;
  })();

  if (seconds === null) return null;
  return minutes * 60 + seconds;
}

/**
 * 将增强行内容按 `<mm:ss.xx>` 标签拆分为 `(start, text)` token。
 * 首个标签之前的文本（罕见）被丢弃，与常见 LRC 工具行为一致。
 */
function parseWordTokens(content: string): Array<[number, string]> {
  const tokens: Array<[number, string]> = [];
  let curTs: number | null = null;
  let curText = '';
  let i = 0;

  while (i < content.length) {
    if (content[i] === '<') {
      const closeRel = content.indexOf('>', i);
      if (closeRel >= 0) {
        const inner = content.slice(i + 1, closeRel);
        const ts = parseTimestamp(inner);
        if (ts !== null) {
          if (curTs !== null) {
            const text = curText.trim();
            if (text) tokens.push([curTs, text]);
          }
          curText = '';
          curTs = ts;
          i = closeRel + 1;
          continue;
        }
      }
    }
    curText += content[i];
    i += 1;
  }

  if (curTs !== null) {
    const text = curText.trim();
    if (text) tokens.push([curTs, text]);
  }

  return tokens;
}

/**
 * 从一行中提取前导 `[...]` 标签，返回解析后的行级时间戳、剩余内容与
 * `[offset:...]`（毫秒）。
 */
function splitLine(line: string): { timestamps: number[]; content: string; offsetMs: number | null } {
  const timestamps: number[] = [];
  let offsetMs: number | null = null;
  let rest = line.trim();

  while (rest.startsWith('[')) {
    const close = rest.indexOf(']');
    if (close < 0) break;
    const inner = rest.slice(1, close);
    const after = rest.slice(close + 1).trimStart();

    // 时间戳标签以数字开头；元数据标签（ar/ti/offset/...）以字母开头
    if (/^\d/.test(inner)) {
      const ts = parseTimestamp(inner);
      if (ts !== null) timestamps.push(ts);
    } else {
      const offsetMatch = inner.split(':').filter((k) => k.trim().toLowerCase() === 'offset');
      if (offsetMatch.length > 0) {
        const value = inner.split(':').slice(1).join(':').trim();
        const parsed = Number(value);
        if (!Number.isNaN(parsed)) offsetMs = parsed;
      }
    }

    rest = after;
  }

  return { timestamps, content: rest, offsetMs };
}

/**
 * 解析 LRC / 增强 LRC 文本为有序段。无任何带时间戳歌词行时抛错。
 */
export function parseLrc(text: string): IKtvParsedLrc {
  const entries: IRawEntry[] = [];
  // 空行上的时间戳（如结尾的 `[mm:ss.xx]`）不产生段，它们标记前一行高亮的结束位置
  const breaks: number[] = [];
  let offsetSecs = 0;

  for (const rawLine of text.split(/\r?\n/)) {
    const { timestamps, content, offsetMs } = splitLine(rawLine);
    if (offsetMs !== null) offsetSecs = offsetMs / 1000;
    if (timestamps.length === 0) continue;

    if (!content.trim()) {
      for (const ts of timestamps) {
        breaks.push(Math.max(ts + offsetSecs, 0));
      }
      continue;
    }

    const wordTokens = content.includes('<') ? parseWordTokens(content) : [];
    const effectiveWordTokens = wordTokens.length > 0 ? wordTokens : null;

    // 段的展示文本（剥离词标签）
    const displayText = effectiveWordTokens ? effectiveWordTokens.map(([, w]) => w).join(' ') : content.trim();

    for (const ts of timestamps) {
      entries.push({
        start: Math.max(ts + offsetSecs, 0),
        text: displayText,
        word_tokens: effectiveWordTokens,
      });
    }
  }

  if (entries.length === 0) {
    throw new Error('No timestamped lyric lines found in the provided LRC');
  }

  entries.sort((a, b) => a.start - b.start);

  // 段的高亮结束于其后最早边界：下一行开始或空时间戳标记，取先到者
  const boundaries: number[] = [...entries.map((e) => e.start), ...breaks];
  boundaries.sort((a, b) => a - b);

  const segments: IKtvLrcSegment[] = [];

  for (const entry of entries) {
    const segStart = entry.start;
    const segEnd = boundaries.find((b) => b > segStart + 1e-6) ?? segStart + LAST_SEGMENT_SECS;

    const words: IKtvLrcWord[] = entry.word_tokens
      ? entry.word_tokens.map(([start, word], i) => {
          const next = entry.word_tokens?.[i + 1];
          const end = next ? Math.max(next[0] + offsetSecs, start) : Math.max(segEnd, start);
          return { word, start, end };
        })
      : [{ word: entry.text, start: segStart, end: segEnd }];

    segments.push({ text: entry.text, start: segStart, end: segEnd, words });
  }

  return { segments };
}
