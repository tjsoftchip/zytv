/**
 * builtin 内置源注册 —— kw/kg 搜索源（TS 行为移植自 lx-music，能力边界见 kwkg.ts）。
 * 启动时幂等注册；注册后 registry 的 implemented=true，音乐页源下拉即可选择。
 */
import { registerMusicAdapter } from '../registry';
import { kgAdapter, kwAdapter } from './kwkg';
import { mgAdapter } from './mg';
import { wyAdapter } from './wy';

let inited = false;

/** 注册全部内置源（幂等；单源失败不影响其它） */
export function registerBuiltinAdapters(): void {
  if (inited) return;
  inited = true;
  registerMusicAdapter('kw', kwAdapter, '酷我音乐');
  registerMusicAdapter('kg', kgAdapter, '酷狗音乐');
  registerMusicAdapter('mg', mgAdapter, '咪咕音乐');
  registerMusicAdapter('wy', wyAdapter, '网易云音乐');
}
