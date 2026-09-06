import { apiRequest as request } from '@/utils/request';

/** 服务器播放器 API（play/toggle/next/stop/status）；path 存在时播 KTV 本地文件 */
export function serverPlayerPlay(doc: {
  source: string;
  id: string;
  name: string;
  singer: string;
  quality?: string;
  path?: string;
}) {
  return request.request({
    url: '/v1/server-player/play',
    method: 'post',
    data: doc,
  });
}

export function serverPlayerToggle() {
  return request.request({
    url: '/v1/server-player/toggle',
    method: 'post',
  });
}

export function serverPlayerNext() {
  return request.request({
    url: '/v1/server-player/next',
    method: 'post',
  });
}

export function serverPlayerStop() {
  return request.request({
    url: '/v1/server-player/stop',
    method: 'post',
  });
}

export function serverPlayerStatus() {
  return request.request({
    url: '/v1/server-player/status',
    method: 'get',
  });
}
