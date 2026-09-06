/**
 * musicSource custom store —— 自定义聚合源配置的 KV 持久化。
 *
 * 存储位置：tbl_setting 的 musicSources 键（dbService.setting），值类型
 * IMusicCustomSource[]（数组，避免为自定义源单独建表；与设置页其它配置一致）。
 * 首次写入时若键不存在则 add 该行，否则 update（update 对缺失行是空操作）。
 */
import { dbService } from '@main/services/DbService';
import { isArray } from '@shared/modules/validate';
import type { IMusicCustomSource } from '@shared/types/music';
import { randomUUID } from '@zy/crypto';

const SETTING_KEY = 'musicSources' as const;

/** 读全部自定义源（键缺失/非数组视为空列表） */
export async function listCustomSources(): Promise<IMusicCustomSource[]> {
  const value = await dbService.setting.getValue(SETTING_KEY);
  return isArray(value) ? (value as IMusicCustomSource[]) : [];
}

/** 写回全部自定义源；键不存在时先 add 建行 */
async function saveCustomSources(list: IMusicCustomSource[]): Promise<void> {
  const existed = (await dbService.setting.get(SETTING_KEY)) != null;
  if (existed) {
    await dbService.setting.update({ key: SETTING_KEY, value: list });
  } else {
    await dbService.setting.add({ key: SETTING_KEY, value: list });
  }
}

export interface IMusicCustomSourceInput {
  name: string;
  type: IMusicCustomSource['type'];
  api: string;
  ext?: string;
  isActive?: boolean;
}

/** 新增自定义源（返回插入后完整记录） */
export async function addCustomSource(input: IMusicCustomSourceInput): Promise<IMusicCustomSource> {
  const list = await listCustomSources();
  const doc: IMusicCustomSource = {
    id: randomUUID(),
    name: input.name,
    type: input.type,
    api: input.api,
    ext: input.ext,
    isActive: input.isActive !== false,
    createdAt: Date.now(),
  };
  list.push(doc);
  await saveCustomSources(list);
  return doc;
}

/** 按 id 更新（名称/地址/类型/启停均可）；不存在返回 null */
export async function updateCustomSource(
  id: string,
  patch: Partial<Pick<IMusicCustomSource, 'name' | 'type' | 'api' | 'ext' | 'isActive'>>,
): Promise<IMusicCustomSource | null> {
  const list = await listCustomSources();
  const idx = list.findIndex((s) => s.id === id);
  if (idx < 0) return null;
  list[idx] = { ...list[idx], ...patch, id: list[idx].id };
  await saveCustomSources(list);
  return list[idx];
}

/**
 * 幂等写入（导入用）：按 id 已存在则更新 name/isActive/api 并返回 'updated'，
 * 否则追加并返回 'created'。id 由调用方给定（稳定哈希），保证重复导入去重。
 */
export async function upsertCustomSource(doc: IMusicCustomSource): Promise<'created' | 'updated'> {
  const list = await listCustomSources();
  const idx = list.findIndex((s) => s.id === doc.id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], name: doc.name, api: doc.api, isActive: doc.isActive !== false };
    await saveCustomSources(list);
    return 'updated';
  }
  list.push(doc);
  await saveCustomSources(list);
  return 'created';
}

/** 删除（id 列表为空视为清空全部）；返回实际删除数量 */
export async function removeCustomSources(ids: string[]): Promise<number> {
  const list = await listCustomSources();
  const removed = ids.length ? list.filter((s) => ids.includes(s.id)) : list;
  const keep = ids.length ? list.filter((s) => !ids.includes(s.id)) : [];
  if (!removed.length) return 0;
  await saveCustomSources(keep);
  return removed.length;
}
