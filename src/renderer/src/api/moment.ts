import { apiRequest as request } from '@/utils/request';

/** moment */

export function fetchMomentRelated() {
  return request.request({
    url: '/v1/moment/related',
    method: 'get',
  });
}

/** history */

export function fetchHistoryPage(doc) {
  return request.request({
    url: '/v1/moment/history/page',
    method: 'get',
    params: doc,
  });
}

export function addHistory(doc) {
  return request.request({
    url: '/v1/moment/history',
    method: 'post',
    data: doc,
  });
}

export function delHistory(doc) {
  return request.request({
    url: `/v1/moment/history`,
    method: 'delete',
    data: doc,
  });
}

export function putHistory(doc) {
  return request.request({
    url: `/v1/moment/history`,
    method: 'put',
    data: doc,
  });
}

export function findHistory(doc) {
  return request.request({
    url: `/v1/moment/history/find`,
    method: 'get',
    params: doc,
  });
}

/** star */

export function addStar(doc) {
  return request.request({
    url: `/v1/moment/star`,
    method: 'post',
    data: doc,
  });
}
export function delStar(doc) {
  return request.request({
    url: `/v1/moment/star`,
    method: 'delete',
    data: doc,
  });
}
export function putStar(doc) {
  return request.request({
    url: `/v1/moment/star`,
    method: 'put',
    data: doc,
  });
}
export function fetchStarPage(doc) {
  return request.request({
    url: '/v1/moment/star/page',
    method: 'get',
    params: doc,
  });
}

export function fetchStarDetail(id) {
  return request.request({
    url: `/v1/moment/star/${id}`,
    method: 'get',
  });
}

export function findStar(doc) {
  return request.request({
    url: `/v1/moment/star/find`,
    method: 'get',
    params: doc,
  });
}

/** 追剧订阅：添加（幂等 siteSource+videoId） */
export function addSubscribe(doc) {
  return request.request({
    url: '/v1/moment/subscribe',
    method: 'post',
    data: doc,
  });
}

/** 追剧订阅：取消（id 数组或 siteSource+videoId） */
export function removeSubscribe(doc) {
  return request.request({
    url: '/v1/moment/subscribe',
    method: 'delete',
    data: doc,
  });
}

/** 追剧订阅：更新（lastIndex / notifyEnabled） */
export function putSubscribe(doc) {
  return request.request({
    url: '/v1/moment/subscribe',
    method: 'put',
    data: doc,
  });
}

/** 追剧订阅：分页列表 */
export function fetchSubscribePage(doc) {
  return request.request({
    url: '/v1/moment/subscribe/page',
    method: 'get',
    params: doc,
  });
}

/** 追剧订阅：是否已订阅（详情页按钮态） */
export function findSubscribe(doc) {
  return request.request({
    url: '/v1/moment/subscribe/find',
    method: 'get',
    params: doc,
  });
}

/** 追剧订阅：有更新的订阅数（TV 首页横幅） */
export function fetchSubscribeUpdatesCount() {
  return request.request({
    url: '/v1/moment/subscribe/updates/count',
    method: 'get',
  });
}

/** 家长控制：配置查询（不含 pinHash） */
export function fetchParentalConfig() {
  return request.request({
    url: '/v1/system/parental/config',
    method: 'get',
  });
}

/** 家长控制：设置/修改 PIN（软键盘输入 4-8 位数字） */
export function setParentalPin(pin: string) {
  return request.request({
    url: '/v1/system/parental/pin',
    method: 'post',
    data: { pin },
  });
}

/** 家长控制：PIN 校验（退出儿童模式/改设置前） */
export function verifyParentalPin(pin: string) {
  return request.request({
    url: '/v1/system/parental/verify',
    method: 'post',
    data: { pin },
  });
}

/** 家长控制：总开关（启用需已设 PIN） */
export function setParentalEnabled(enabled: boolean) {
  return request.request({
    url: '/v1/system/parental/enabled',
    method: 'post',
    data: { enabled },
  });
}

/** 家长控制：每日时长上限（分钟）与白名单站点 */
export function putParentalRules(doc: { dailyLimitMinutes?: number; allowedSites?: string[] }) {
  return request.request({
    url: '/v1/system/parental/rules',
    method: 'post',
    data: doc,
  });
}

/** 家长控制：状态查询（儿童模式生效 + 今日已看/剩余分钟） */
export function fetchParentalStatus() {
  return request.request({
    url: '/v1/system/parental/status',
    method: 'get',
  });
}

/** KTV 演唱评分：提交最终分（演唱结束落库） */
export function addKtvScore(doc: {
  songHash: string;
  songTitle?: string;
  singer?: string;
  score: number;
  mode?: 'solo' | 'duet';
}) {
  return request.request({
    url: '/v1/ktv/score',
    method: 'post',
    data: doc,
  });
}

/** KTV 演唱评分：排行榜（range=today|week|all + 关键词） */
export function fetchKtvScoreRank(doc?: { range?: 'today' | 'week' | 'all'; kw?: string; limit?: number }) {
  return request.request({
    url: '/v1/ktv/score/rank',
    method: 'get',
    params: doc,
  });
}

/** KTV 演唱评分：同曲历史成绩（VS 对比） */
export function fetchKtvScoreBySong(hash: string, singer?: string) {
  return request.request({
    url: `/v1/ktv/score/song/${hash}`,
    method: 'get',
    params: singer ? { singer } : undefined,
  });
}
