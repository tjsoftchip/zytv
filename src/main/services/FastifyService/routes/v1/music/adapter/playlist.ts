/**
 * 自定义歌单 store —— 用户收藏的 KV 持久化（tbl_setting.musicPlaylists）。
 * 内置默认"我的收藏"歌单（id=__favorites__，懒创建）；歌曲以 source:id 去重。
 */
import { dbService } from '@main/services/DbService';
import { isArray } from '@shared/modules/validate';
import type { IMusicPlaylist, IMusicPlaylistSong } from '@shared/types/music';
import { MUSIC_FAVORITES_ID, musicSongKey } from '@shared/types/music';
import { randomUUID } from '@zy/crypto';

const SETTING_KEY = 'musicPlaylists' as const;
/** 默认收藏歌单展示名（前端渲染时按 i18n 翻译，存储用固定英文键） */
const FAVORITES_DISPLAY_NAME = 'favorites';

/** 读全部歌单（键缺失/非数组视为空列表） */
export async function listPlaylists(): Promise<IMusicPlaylist[]> {
  const value = await dbService.setting.getValue(SETTING_KEY);
  return isArray(value) ? (value as IMusicPlaylist[]) : [];
}

/** 写回全部歌单 */
async function savePlaylists(list: IMusicPlaylist[]): Promise<void> {
  const existed = (await dbService.setting.get(SETTING_KEY)) != null;
  if (existed) {
    await dbService.setting.update({ key: SETTING_KEY, value: list });
  } else {
    await dbService.setting.add({ key: SETTING_KEY, value: list });
  }
}

/** 取单个歌单（不存在返回 null；id 缺省取默认收藏歌单） */
export async function getPlaylist(id?: string): Promise<IMusicPlaylist | null> {
  const target = id ?? MUSIC_FAVORITES_ID;
  const list = await listPlaylists();
  return list.find((p) => p.id === target) ?? null;
}

/** 确保存在（id 缺省为默认收藏），懒创建并返回整个列表（供调用方直接修改后保存，避免读后写竞态） */
export async function ensurePlaylistList(
  id?: string,
  name = FAVORITES_DISPLAY_NAME,
): Promise<{ list: IMusicPlaylist[]; playlist: IMusicPlaylist }> {
  const target = id ?? MUSIC_FAVORITES_ID;
  const list = await listPlaylists();
  let playlist = list.find((p) => p.id === target);
  if (!playlist) {
    playlist = { id: target, name, songs: [], createdAt: Date.now(), updatedAt: Date.now() };
    list.push(playlist);
    await savePlaylists(list);
  }
  return { list, playlist };
}

/**
 * 加歌（source:id 去重，重复返回 false）；id 缺省加进默认收藏。
 *  直接操作内存列表并保存，避免读后写竞态丢失修改。
 */
export async function addSongToPlaylist(song: IMusicPlaylistSong, id?: string): Promise<boolean> {
  const target = id ?? MUSIC_FAVORITES_ID;
  const { list, playlist } = await ensurePlaylistList(target);
  const key = musicSongKey(song);
  if (playlist.songs.some((s) => musicSongKey(s) === key)) return false;
  playlist.songs.unshift(song);
  playlist.updatedAt = Date.now();
  await savePlaylists(list);
  return true;
}

/**
 * 按歌单 id 移除歌曲（keys 为空则清空该歌单）。
 *  直接操作内存列表并保存，避免读后写竞态丢失修改。
 */
export async function removeSongsFromPlaylist(keys: string[], id?: string): Promise<number> {
  const target = id ?? MUSIC_FAVORITES_ID;
  const list = await listPlaylists();
  const playlist = list.find((p) => p.id === target);
  if (!playlist) return 0;
  const before = playlist.songs.length;
  playlist.songs = keys.length ? playlist.songs.filter((s) => !keys.includes(musicSongKey(s))) : [];
  playlist.updatedAt = Date.now();
  await savePlaylists(list);
  return before - playlist.songs.length;
}

/** 新建自定义歌单；重名返回 null（id 用 UUID 避免同毫秒碰撞） */
export async function createPlaylist(name: string): Promise<IMusicPlaylist | null> {
  const list = await listPlaylists();
  if (list.some((p) => p.name === name)) return null;
  const doc: IMusicPlaylist = {
    id: `pl_${randomUUID()}`,
    name,
    songs: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  list.push(doc);
  await savePlaylists(list);
  return doc;
}

/** 删除歌单（默认收藏不允许删除，返回 false） */
export async function removePlaylist(id: string): Promise<boolean> {
  if (id === MUSIC_FAVORITES_ID) return false;
  const list = await listPlaylists();
  const keep = list.filter((p) => p.id !== id);
  if (keep.length === list.length) return false;
  await savePlaylists(keep);
  return true;
}
