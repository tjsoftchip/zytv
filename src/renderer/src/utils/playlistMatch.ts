/**
 * 歌单导入匹配引擎：把解析出的（歌名，歌手）条目与本地 KTV 曲库（tbl_ktv_songs
 * 的 title/artist/album）做规范化模糊匹配，输出三态：
 * - exact：唯一命中（规范化后歌名+歌手全等，或歌名全等且歌手为空查询）
 * - multi：多候选（规范化歌名相等的多条，或多字段部分命中），交确认 UI 手选
 * - miss ：无候选，可跳在线搜索
 */
import type { IPlaylistEntry } from './playlistImport';

export interface IKtvSongLike {
  id: string;
  title: string;
  artist: string;
  album?: string;
}

export type IMatchState = 'exact' | 'multi' | 'miss';

export interface IMatchResult {
  entry: IPlaylistEntry;
  state: IMatchState;
  /** exact = 命中曲库项；multi = 候选列表（按相关度降序） */
  candidates: IKtvSongLike[];
}

/** 规范化：小写、去空格与常见装饰符（全半角空格/引号/括号内容保留，仅去标点噪音） */
const normalize = (s: string): string =>
  (s || '')
    .toLowerCase()
    .replace(/[\s'’"“”·・]/g, '')
    .replace(/[(（].*?[)）]/g, '');

const sameSong = (a: string, b: string): boolean => normalize(a) === normalize(b);

/** 候选相关度：歌名相等 > 歌名包含 > 歌手匹配加权 */
const score = (entry: IPlaylistEntry, song: IKtvSongLike): number => {
  const nEntry = normalize(entry.name);
  const nTitle = normalize(song.title);
  const nSinger = normalize(entry.singer);
  const nArtist = normalize(song.artist);
  let s = 0;
  if (nTitle === nEntry) s += 100;
  else if (nTitle.includes(nEntry) || nEntry.includes(nTitle)) s += 40;
  if (nSinger && (nArtist === nSinger || nArtist.includes(nSinger) || nSinger.includes(nArtist))) s += 30;
  return s;
};

/** 单条目匹配：曲库中规范化歌名相等（且歌手相等或条目无歌手）视为 exact；多条命中取相关度最高的候选集 */
export const matchEntry = (entry: IPlaylistEntry, songs: IKtvSongLike[]): IMatchResult => {
  const scored = songs
    .map((song) => ({ song, s: score(entry, song) }))
    .filter((x) => x.s >= 40) // 至少歌名相等/包含才入围
    .sort((a, b) => b.s - a.s);

  if (scored.length === 0) return { entry, state: 'miss', candidates: [] };

  const top = scored[0]!.s;
  const candidates = scored.filter((x) => x.s >= Math.max(40, top - 30)).map((x) => x.song);

  // 唯一候选且歌名+歌手均精确相等（或条目未提供歌手只看歌名）→ exact
  const best = candidates[0]!;
  const nameOk = sameSong(entry.name, best.title);
  const singerOk = !entry.singer || sameSong(entry.singer, best.artist);
  if (candidates.length === 1 && nameOk && singerOk) {
    return { entry, state: 'exact', candidates: [best] };
  }

  return { entry, state: 'multi', candidates };
};

/** 批量匹配 */
export const matchPlaylist = (entries: IPlaylistEntry[], songs: IKtvSongLike[]): IMatchResult[] =>
  entries.map((entry) => matchEntry(entry, songs));

/** 汇总统计（确认 UI 顶部展示） */
export const matchSummary = (results: IMatchResult[]) => ({
  exact: results.filter((r) => r.state === 'exact').length,
  multi: results.filter((r) => r.state === 'multi').length,
  miss: results.filter((r) => r.state === 'miss').length,
  total: results.length,
});
