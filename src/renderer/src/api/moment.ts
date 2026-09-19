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
