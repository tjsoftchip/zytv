/**
 * 影视库媒体源 store —— 自定义源配置的 KV 持久化。
 *
 * 存储位置：tbl_setting 的 mediaSources 键（dbService.setting），值类型
 * IMediaSource[]（数组，避免为媒体源单独建表；与 music/adapter/store.ts 同模式）。
 * 首次写入时若键不存在则 add 该行，否则 update（update 对缺失行是空操作）。
 */
import { dbService } from '@main/services/DbService';
import { isArray } from '@shared/modules/validate';
import type { IMediaSource } from '@shared/types/library';
import { randomUUID } from '@zy/crypto';

const SETTING_KEY = 'mediaSources' as const;

/** 读全部媒体源（键缺失/非数组视为空列表） */
export async function listMediaSources(): Promise<IMediaSource[]> {
  const value = await dbService.setting.getValue(SETTING_KEY);
  return isArray(value) ? (value as IMediaSource[]) : [];
}

/** 写回全部媒体源；键不存在时先 add 建行 */
async function saveMediaSources(list: IMediaSource[]): Promise<void> {
  const existed = (await dbService.setting.get(SETTING_KEY)) != null;
  if (existed) {
    await dbService.setting.update({ key: SETTING_KEY, value: list });
  } else {
    await dbService.setting.add({ key: SETTING_KEY, value: list });
  }
}

export interface IMediaSourceInput {
  name: string;
  type: IMediaSource['type'];
  path: string;
  isActive?: boolean;
}

/** 新增媒体源（返回插入后完整记录） */
export async function addMediaSource(input: IMediaSourceInput): Promise<IMediaSource> {
  const list = await listMediaSources();
  const doc: IMediaSource = {
    id: randomUUID(),
    name: input.name,
    type: input.type,
    path: input.path,
    isActive: input.isActive !== false,
    createdAt: Date.now(),
  };
  list.push(doc);
  await saveMediaSources(list);
  return doc;
}

/** 按 id 更新（名称/类型/路径/启停）；不存在返回 null */
export async function updateMediaSource(
  id: string,
  patch: Partial<Pick<IMediaSource, 'name' | 'type' | 'path' | 'isActive'>>,
): Promise<IMediaSource | null> {
  const list = await listMediaSources();
  const idx = list.findIndex((s) => s.id === id);
  if (idx < 0) return null;
  list[idx] = { ...list[idx], ...patch, id: list[idx].id };
  await saveMediaSources(list);
  return list[idx];
}

/** 记录扫描完成时间（scan 成功后由调用方更新，供增量扫描/UI 展示） */
export async function markMediaSourceScanned(id: string): Promise<void> {
  const list = await listMediaSources();
  const idx = list.findIndex((s) => s.id === id);
  if (idx < 0) return;
  list[idx] = { ...list[idx], lastScannedAt: Date.now() };
  await saveMediaSources(list);
}

/** 删除（id 列表为空视为清空全部）；返回实际删除数量 */
export async function removeMediaSources(ids: string[]): Promise<number> {
  const list = await listMediaSources();
  const removed = ids.length ? list.filter((s) => ids.includes(s.id)) : list;
  const keep = ids.length ? list.filter((s) => !ids.includes(s.id)) : [];
  if (!removed.length) return 0;
  await saveMediaSources(keep);
  return removed.length;
}
