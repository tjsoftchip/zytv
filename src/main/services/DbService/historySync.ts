import type { HistoryModel } from './schemas/history';

/** 同步文档：tbl_history 行的 JSON 序列化形态（云端 history.json 与本地行同构） */
export type IHistorySyncDoc = HistoryModel;

/**
 * 业务身份键：同一剧集/影片在多设备上 id 不同（各端 add 各自生成 UUID），
 * 需按 type+siteSource+videoId 归并；无 videoId 的记录（直播/解析/搜索）无法跨设备
 * 识别为同一条，退化为按 id 独立同步（各端各自保留，不合并不去重）。
 */
export const historyIdentityKey = (doc: IHistorySyncDoc): string => {
  if (doc.videoId) return `${doc.type}|${doc.siteSource ?? ''}|${doc.videoId}`;
  return `id|${doc.id}`;
};

/** 单条冲突判定：updatedAt 新者胜；时间相同（同 ms 落库）时 watchTime 大者胜 */
export const pickHistoryWinner = (local: IHistorySyncDoc, remote: IHistorySyncDoc): IHistorySyncDoc => {
  const lu = local.updatedAt ?? 0;
  const ru = remote.updatedAt ?? 0;
  if (lu !== ru) return lu > ru ? local : remote;
  return (local.watchTime ?? 0) >= (remote.watchTime ?? 0) ? local : remote;
};

export interface IHistoryMergeResult {
  /** 合并后的全量列表（上传云端覆盖 history.json） */
  merged: IHistorySyncDoc[];
  /** 需写回本地库的行（远端胜出整行覆盖 / 本地胜出但 syncVersion 需递增传播 / 补盖 deviceId） */
  localUpdates: IHistorySyncDoc[];
  /** 需从本地库删除的行 id（业务身份被远端不同 id 的记录胜出，本地旧行成为孤儿） */
  localRemoveIds: string[];
}

/**
 * 双向合并本地与云端 history 列表：
 * - 按 identityKey 归并，冲突取胜者；本地胜出且曾与远端冲突时 syncVersion 递增
 *   （保证其他设备下次增量拉取能看到解决结果）；远端胜出整行采纳。
 * - 本地独有（含补盖 deviceId 后产生变化的行）原样保留并上传。
 * - 不做删除传播（v1 无墓碑）：本地清空历史不会删除云端已有记录，
 *   全量覆盖语义仍走原有 cloudResume。
 */
export const mergeHistoryLists = (local: IHistorySyncDoc[], remote: IHistorySyncDoc[]): IHistoryMergeResult => {
  const merged = new Map<string, IHistorySyncDoc>();
  const localUpdates: IHistorySyncDoc[] = [];
  const localRemoveIds: string[] = [];

  for (const doc of local) {
    merged.set(historyIdentityKey(doc), doc);
  }

  for (const r of remote) {
    const key = historyIdentityKey(r);
    const l = merged.get(key);

    if (!l) {
      // 远端独有：采纳进本地
      merged.set(key, r);
      localUpdates.push(r);
      continue;
    }

    const winner = pickHistoryWinner(l, r);
    if (winner === r) {
      merged.set(key, r);
      localUpdates.push(r);
      if (l.id !== r.id) {
        // 本地旧行 id 与胜者不同：成为孤儿，从本地库删除
        localRemoveIds.push(l.id);
      }
    } else if (r.syncVersion > 0 && r.syncVersion >= l.syncVersion) {
      // 本地胜出但远端曾参与同步且版本不落后（活跃冲突）：递增以传播解决结果。
      // 远端 syncVersion=0 视为从未同步的存量/旧数据，不 bump（首轮合并保持稳定）。
      const bumped: IHistorySyncDoc = { ...l, syncVersion: Math.max(l.syncVersion, r.syncVersion) + 1 };
      merged.set(key, bumped);
      localUpdates.push(bumped);
    }
  }

  return { merged: [...merged.values()], localUpdates, localRemoveIds };
};
