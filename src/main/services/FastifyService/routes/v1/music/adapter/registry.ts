/**
 * musicSource adapter registry —— 在线音乐源适配器注册表。
 *
 * 镜像 film CMS 的 adapter 出口心智：各平台源实现 IMusicSourceAdapter
 * （见 @shared/types/music），在此统一注册；Fastify /v1/music/* 路由
 * 按 source id 取实例分发。P0 阶段内置源仅注册元信息（元数据表），
 * 具体源实现随后续批次接入（验证源 → 下载转 KTV → …）。
 */
import type { IMusicSourceAdapter, IMusicSourceMeta, MusicSourceId } from '@shared/types/music';

/** 内置源元信息表（镜像 lx-music-desktop 的 sources 列表） */
const BUILTIN_META: IMusicSourceMeta[] = [
  { id: 'kw', name: '酷我音乐', disabled: false, supportQualitys: { kw: ['128k', '320k', 'flac'] } },
  { id: 'kg', name: '酷狗音乐', disabled: false, supportQualitys: { kg: ['128k', '320k', 'flac'] } },
  { id: 'tx', name: 'QQ音乐', disabled: false, supportQualitys: { tx: ['128k', '320k', 'flac'] } },
  { id: 'wy', name: '网易云音乐', disabled: false, supportQualitys: { wy: ['128k', '320k'] } },
  { id: 'mg', name: '咪咕音乐', disabled: false, supportQualitys: { mg: ['128k', '320k', 'flac'] } },
  { id: 'xm', name: '虾米音乐', disabled: true, supportQualitys: { xm: ['128k'] } },
];

/** 已接入的实现（id → adapter 实例）；P0 骨架阶段为空，随批次填充 */
const registry = new Map<string, IMusicSourceAdapter>();

/** 已接入实现的展示名（id → name；注册时传入，默认取 id） */
const registryNames = new Map<string, string>();

/** 注册一个源实现（返回是否注册成功；重复注册覆盖并返回 false） */
export function registerMusicAdapter(id: string, adapter: IMusicSourceAdapter, name?: string): boolean {
  const existed = registry.has(id);
  registry.set(id, adapter);
  if (name) registryNames.set(id, name);
  return !existed;
}

/** 取源实现（未接入返回 undefined） */
export function getMusicAdapter(id: string): IMusicSourceAdapter | undefined {
  return registry.get(id);
}

/** 源元信息列表（内置元数据 + 已接入的动态源），供源管理/设置页/搜索缺省轮询展示 */
export function listMusicSourceMeta(): Array<IMusicSourceMeta & { implemented: boolean }> {
  const builtin = BUILTIN_META.map((meta) => ({ ...meta, implemented: registry.has(meta.id) }));
  const dynamic = [...registry.keys()]
    .filter((id) => !BUILTIN_META.some((m) => m.id === id))
    .map((id) => ({ id, name: registryNames.get(id) ?? id, disabled: false, implemented: true }));
  return [...builtin, ...dynamic];
}

/** 取单个源元信息（含自定义源占位；内置缺省时按 id 生成） */
export function getMusicSourceMeta(id: string): (IMusicSourceMeta & { implemented: boolean }) | undefined {
  const builtin = BUILTIN_META.find((m) => m.id === id);
  if (builtin) return { ...builtin, implemented: registry.has(id) };
  if (registry.has(id)) {
    return { id, name: id, disabled: false, implemented: true };
  }
  return undefined;
}

export type { IMusicSourceAdapter, IMusicSourceMeta, MusicSourceId };
