/**
 * 自定义源注册恢复 —— 路由装载时从 tbl_setting.musicSources 读已启用源，
 * 按类型接回 registry（musicfree 插件 / userApi 脚本），解决重启后源丢失。
 *
 * adapter id 统一使用持久化行的 id（custom.id），保证 UI 源下拉/搜索引用的
 * source 与 registry 一致（userApi 历史实现即如此）。
 */
import { registerMusicFreePlugin } from './musicfree';
import { listCustomSources } from './store';
import { registerUserApiAdapter } from './userApi';

export interface IMusicRestoreResult {
  restored: number;
  skipped: number;
  failed: Array<{ name: string; message: string }>;
}

/** 恢复全部已启用自定义源（幂等：已注册的 register* 内部会跳过） */
export async function restoreCustomMusicSources(): Promise<IMusicRestoreResult> {
  const result: IMusicRestoreResult = { restored: 0, skipped: 0, failed: [] };
  const sources = await listCustomSources();
  for (const source of sources) {
    if (!source.isActive) {
      result.skipped += 1;
      continue;
    }
    try {
      if (source.type === 'musicfree') {
        await registerMusicFreePlugin(source.id, source.api, source.name);
        result.restored += 1;
      } else if (source.type === 'userApi') {
        registerUserApiAdapter(source);
        result.restored += 1;
      }
      // http：执行引擎未接入，跳过（不影响其它源）
    } catch (error) {
      result.failed.push({ name: source.name, message: (error as Error)?.message ?? String(error) });
    }
  }
  return result;
}
