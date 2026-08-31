/**
 * TV 播放页片头/片尾记录点（localStorage 持久化）。
 *
 * 记录点按 源+影片 维度存储一份，任一集设置后对该影片所有集生效：
 *   localStorage["tv-skip:<uuid>:<vodId>"] = { head, tail }
 * 兼容旧结构（按集独立存储）：读取时取任一集的有效记录升级为整剧记录。
 */
import type { Ref } from 'vue';
import { computed, ref } from 'vue';

/** 整部剧的片头/片尾记录点（秒），0 表示未记录 */
export interface SkipMark {
  head: number;
  tail: number;
}

const normalize = (raw: unknown): SkipMark => {
  const head = Number((raw as SkipMark)?.head);
  const tail = Number((raw as SkipMark)?.tail);
  // 单边记录（只设了片头或只设了片尾）同样有效
  return {
    head: Number.isFinite(head) && head > 0 ? head : 0,
    tail: Number.isFinite(tail) && tail > 0 ? tail : 0,
  };
};

export function useTvSkipMarks(storageKey: Ref<string>) {
  /** 当前影片的记录点：任一集设置后即对该影片所有集生效 */
  const skipMark = ref<SkipMark>({ head: 0, tail: 0 });

  /** 跳片头记录点（秒） */
  const skipHeadTime = computed(() => skipMark.value.head);
  /** 跳片尾记录点（秒） */
  const skipTailTime = computed(() => skipMark.value.tail);

  /** 恢复持久化记录点；写入即落盘，关闭软件重启后依然生效 */
  const load = (): void => {
    if (!storageKey.value) return;
    try {
      const data = JSON.parse(window.localStorage.getItem(storageKey.value) || '{}');
      if ((data as SkipMark)?.head !== undefined || (data as SkipMark)?.tail !== undefined) {
        skipMark.value = normalize(data);
        return;
      }
      // 兼容旧结构（按集独立存储）：取任一集的有效记录升级为整剧记录
      const mark: SkipMark = { head: 0, tail: 0 };
      for (const epMark of Object.values(data)) {
        const m = normalize(epMark);
        if (!mark.head && m.head) mark.head = m.head;
        if (!mark.tail && m.tail) mark.tail = m.tail;
        if (mark.head && mark.tail) break;
      }
      skipMark.value = mark;
    } catch {
      /* 忽略损坏的历史记录 */
    }
  };

  const save = (): void => {
    if (!storageKey.value) return;
    try {
      if (skipMark.value.head > 0 || skipMark.value.tail > 0) {
        window.localStorage.setItem(storageKey.value, JSON.stringify(skipMark.value));
      } else {
        window.localStorage.removeItem(storageKey.value);
      }
    } catch {
      /* 存储不可用时静默降级为仅本次会话生效 */
    }
  };

  /** 更新整剧记录点并立即持久化；双项归零时随写随清存储 */
  const set = (part: 'head' | 'tail', value: number): void => {
    skipMark.value = { ...skipMark.value, [part]: Math.max(value, 0) };
    save();
  };

  return { skipHeadTime, skipTailTime, load, set };
}
