import { describe, expect, it } from 'vitest';

import type { IHistorySyncDoc } from '../historySync';
import { historyIdentityKey, mergeHistoryLists, pickHistoryWinner } from '../historySync';

let seq = 0;
const row = (overrides: Partial<IHistorySyncDoc> = {}): IHistorySyncDoc => {
  seq += 1;
  return {
    id: `local-${seq}`,
    type: 1,
    relateId: null,
    siteSource: 'site1',
    playEnd: false,
    videoId: 'v1',
    videoImage: '',
    videoName: '剧名',
    videoIndex: '第1集',
    watchTime: 100,
    duration: 1000,
    skipTimeInEnd: 0,
    skipTimeInStart: 0,
    deviceId: '',
    syncVersion: 0,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
};

describe('historyIdentityKey', () => {
  it('有 videoId 时按 type+siteSource+videoId 归并（id 不同也算同一条）', () => {
    expect(historyIdentityKey(row({ id: 'a', videoId: 'x' }))).toBe(historyIdentityKey(row({ id: 'b', videoId: 'x' })));
  });

  it('无 videoId 时退化为按 id（直播/解析/搜索记录不跨设备归并）', () => {
    const a = row({ id: 'a', videoId: null });
    const b = row({ id: 'b', videoId: null });
    expect(historyIdentityKey(a)).toBe('id|a');
    expect(historyIdentityKey(b)).toBe('id|b');
  });
});

describe('pickHistoryWinner', () => {
  it('updatedAt 新者胜', () => {
    const old = row({ updatedAt: 1000 });
    const fresh = row({ updatedAt: 2000 });
    expect(pickHistoryWinner(old, fresh)).toBe(fresh);
    expect(pickHistoryWinner(fresh, old)).toBe(fresh);
  });

  it('updatedAt 相同时 watchTime 大者胜', () => {
    const less = row({ updatedAt: 1000, watchTime: 10 });
    const more = row({ updatedAt: 1000, watchTime: 500 });
    expect(pickHistoryWinner(less, more)).toBe(more);
    expect(pickHistoryWinner(more, less)).toBe(more);
  });

  it('时间与进度都相同时取本地（>=）', () => {
    const l = row({ updatedAt: 1000, watchTime: 100 });
    const r = row({ updatedAt: 1000, watchTime: 100 });
    expect(pickHistoryWinner(l, r)).toBe(l);
  });
});

describe('mergeHistoryLists', () => {
  it('远端独有：采纳并列入 localUpdates', () => {
    const remote = [row({ id: 'r1', videoId: 'r-only', updatedAt: 5000 })];
    const res = mergeHistoryLists([row()], remote);

    expect(res.merged).toHaveLength(2);
    expect(res.localUpdates).toHaveLength(1);
    expect(res.localUpdates[0].id).toBe('r1');
    expect(res.localRemoveIds).toHaveLength(0);
  });

  it('本地独有：原样保留并上传（不产生 localUpdates）', () => {
    const local = [row({ id: 'l1', videoId: 'l-only', deviceId: 'devA' })];
    const res = mergeHistoryLists(local, []);

    expect(res.merged).toHaveLength(1);
    expect(res.merged[0].id).toBe('l1');
    expect(res.localUpdates).toHaveLength(0);
    expect(res.localRemoveIds).toHaveLength(0);
  });

  it('冲突-远端胜：本地旧行同 id 时整行覆盖，不同 id 时旧行进删除列表', () => {
    // 同 id：远端更新
    const sameId = 'same-id';
    const localSame = row({ id: sameId, updatedAt: 1000, watchTime: 100 });
    const remoteSame = row({ id: sameId, updatedAt: 2000, watchTime: 200 });
    const resSame = mergeHistoryLists([localSame], [remoteSame]);
    expect(resSame.localUpdates).toEqual([remoteSame]);
    expect(resSame.localRemoveIds).toHaveLength(0);

    // 不同 id（两端各自看过同剧）：远端胜，本地旧行成孤儿
    const localDiff = row({ id: 'local-a', videoId: 'v9', updatedAt: 1000, watchTime: 100 });
    const remoteDiff = row({ id: 'remote-b', videoId: 'v9', updatedAt: 2000, watchTime: 200 });
    const resDiff = mergeHistoryLists([localDiff], [remoteDiff]);
    expect(resDiff.localUpdates).toEqual([remoteDiff]);
    expect(resDiff.localRemoveIds).toEqual(['local-a']);
    expect(resDiff.merged).toHaveLength(1); // 归并后只剩胜者一条
  });

  it('冲突-本地胜且远端版本落后：不 bump（落后设备按 sinceVersion 增量拉取必能看到胜出行）', () => {
    const local = row({ id: 'l1', updatedAt: 2000, watchTime: 300, syncVersion: 5 });
    const remote = row({ id: 'r1', updatedAt: 1000, watchTime: 10, syncVersion: 4 });
    const res = mergeHistoryLists([local], [remote]);

    // 远端版本 4 < 本地 5：远端下次 sinceVersion>4 就能拉到本地版本 5 的胜出行，无需 bump
    expect(res.localUpdates).toHaveLength(0);
    expect(res.merged[0].id).toBe('l1');
    expect(res.merged[0].syncVersion).toBe(5);
  });

  it('冲突-本地胜且远端版本持平（同版本级的不同编辑）：syncVersion 递增传播解决结果', () => {
    const local = row({ id: 'l1', updatedAt: 2000, watchTime: 300, syncVersion: 5 });
    const remote = row({ id: 'r1', updatedAt: 1000, watchTime: 10, syncVersion: 5 });
    const res = mergeHistoryLists([local], [remote]);

    // 同版本级冲突：远端 sinceVersion>5 才能拉到解决结果，必须 bump
    expect(res.merged).toHaveLength(1);
    expect(res.merged[0].id).toBe('l1');
    expect(res.merged[0].syncVersion).toBe(6);
    expect(res.localUpdates).toHaveLength(1);
    expect(res.localRemoveIds).toHaveLength(0);
  });

  it('冲突-本地胜且远端 syncVersion 落后很多：仅同步一次后不再递增（收敛）', () => {
    const local = row({ id: 'l1', updatedAt: 2000, watchTime: 300, syncVersion: 10 });
    const remote = row({ id: 'r1', updatedAt: 1000, watchTime: 10, syncVersion: 0 });
    const res = mergeHistoryLists([local], [remote]);

    // 远端版本落后（老设备旧数据），无需 bump，本地不动
    expect(res.localUpdates).toHaveLength(0);
    expect(res.merged[0].syncVersion).toBe(10);
  });

  it('首轮同步存量记录（syncVersion 均 0、无 deviceId）：时间新者胜且版本不互涨', () => {
    const local = row({ id: 'l1', updatedAt: 3000, syncVersion: 0 });
    const remote = row({ id: 'r1', updatedAt: 2000, syncVersion: 0 });
    const res = mergeHistoryLists([local], [remote]);

    expect(res.localUpdates).toHaveLength(0); // 远端落后不回写
    expect(res.merged[0].id).toBe('l1');
    expect(res.merged[0].syncVersion).toBe(0); // 双方版本相同(0>=0)也不 bump? —— 语义见用例
  });

  it('空输入：双方均空返回空结果', () => {
    const res = mergeHistoryLists([], []);
    expect(res.merged).toHaveLength(0);
    expect(res.localUpdates).toHaveLength(0);
    expect(res.localRemoveIds).toHaveLength(0);
  });
});
