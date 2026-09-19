/**
 * 歌单导入解析：把用户粘贴的文本 / txt 文件 / m3u 文件解析成（歌名，歌手）条目。
 *
 * 支持格式（每行一条，容错分隔符）：
 * - "歌名 - 歌手" / "歌手 - 歌名"（约定：行内含一个分隔符时默认 歌名在前；
 *   "歌名,歌手" 等价）
 * - m3u/m3u8：#EXTINF 行取 "duration,歌手 - 歌名"，# 后其余行忽略，
 *   非注释行作为文件路径兜底（文件名去扩展名当歌名）
 * - 无分隔符整行 → 纯歌名（歌手未知，交给匹配引擎全字段搜）
 */

export interface IPlaylistEntry {
  /** 歌名（原始输入，未规范化） */
  name: string;
  /** 歌手（'' = 未提供） */
  singer: string;
  /** 原始行（确认界面回显/排错用） */
  raw: string;
}

/** 通用分隔符：中文/英文破折号、中英文逗号、竖线（每行内取第一个） */
const SEPARATOR = / *[-–—|｜] *|[,，] */;

/** m3u 扩展信息行：#EXTINF:123,歌手 - 歌名 */
const EXTINF = /^#EXTINF:[^,]*,(.*)$/i;

const isM3u = (text: string): boolean => /^\s*#EXTM3U/i.test(text);

const clean = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** 从文件路径/URI 提取歌名兜底（去目录、去扩展名） */
const nameFromPath = (line: string): string => {
  const base = line.split(/[\\/]/).pop() ?? line;
  return clean(base.replace(/\.[a-z0-9]{2,5}$/i, ''));
};

/** 解析单行（非 m3u 注释）→ 条目（null = 跳过空行） */
const parseLine = (line: string): IPlaylistEntry | null => {
  const raw = line;
  const text = clean(line);

  if (!text || text.startsWith('#')) return null;

  // "歌名 - 歌手"（约定歌名在前）或 "歌名,歌手"
  const sep = text.match(SEPARATOR);
  if (sep && sep.index !== undefined) {
    const name = clean(text.slice(0, sep.index));
    const singer = clean(text.slice(sep.index + sep[0].length));
    if (name && singer) return { name, singer, raw };
    if (name) return { name, singer: '', raw };
  }

  // 无分隔符：整行当歌名；像路径则取文件名
  const name = /^[a-z]:[/\\]|^\//i.test(text) || /\.[a-z0-9]{2,5}$/i.test(text) ? nameFromPath(text) : text;
  return name ? { name, singer: '', raw } : null;
};

/** 解析歌单文本 → 去重条目列表（同名同歌手去重） */
export const parsePlaylistText = (text: string): IPlaylistEntry[] => {
  const lines = text.split(/\r?\n/);
  const m3u = isM3u(text);

  const entries: IPlaylistEntry[] = [];
  const seen = new Set<string>();
  // EXTINF 标题信息（m3u）：消费于其后第一个非注释行
  let pendingTitle: string | null = null;

  for (const line of lines) {
    const t = clean(line);

    if (m3u && t.startsWith('#')) {
      const m = t.match(EXTINF);
      pendingTitle = m ? clean(m[1]) : null;
      continue;
    }

    // EXTINF 标题优先："歌手 - 歌名" 或纯歌名
    if (m3u && pendingTitle) {
      const sep = pendingTitle.match(SEPARATOR);
      if (sep && sep.index !== undefined) {
        // 约定 EXTINF 是 "歌手 - 歌名"
        const singer = clean(pendingTitle.slice(0, sep.index));
        const name = clean(pendingTitle.slice(sep.index + sep[0].length));
        if (name) {
          pushEntry(entries, seen, { name, singer, raw: t });
          pendingTitle = null;
          continue;
        }
      } else if (pendingTitle) {
        pushEntry(entries, seen, { name: pendingTitle, singer: '', raw: t });
        pendingTitle = null;
        continue;
      }
      pendingTitle = null;
      // 无有效标题时回落到路径行解析
    }

    const entry = parseLine(line);
    if (entry) pushEntry(entries, seen, entry);
  }

  return entries;
};

const pushEntry = (entries: IPlaylistEntry[], seen: Set<string>, entry: IPlaylistEntry): void => {
  const key = `${entry.name.toLowerCase()}|${entry.singer.toLowerCase()}`;
  if (!entry.name || seen.has(key)) return;
  seen.add(key);
  entries.push(entry);
};

/** 从本机 txt/m3u 文件读取文本（经主进程文件读取桥），解析为条目 */
export const parsePlaylistFile = async (path: string): Promise<IPlaylistEntry[]> => {
  const { bridge } = await import('@/utils/bridge');
  const text = await bridge.readFile(path);
  return parsePlaylistText(String(text ?? ''));
};
