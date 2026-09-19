import { apiRequest as request } from '@/utils/request';

export function dataDbClear(doc) {
  return request.request({
    url: '/v1/data/db/clear',
    method: 'delete',
    data: doc,
  });
}

export function dataDbExport(doc) {
  return request.request({
    url: '/v1/data/db/export',
    method: 'post',
    data: doc,
  });
}

export function dataDbCompleteImport(doc) {
  return request.request({
    url: '/v1/data/db/import/complete',
    method: 'post',
    data: doc,
  });
}

export function dataDbSimpleImport(doc) {
  return request.request({
    url: '/v1/data/db/import/simple',
    method: 'post',
    data: doc,
  });
}

export function dataCloudBackup() {
  return request.request({
    url: '/v1/data/cloud/backup',
    method: 'get',
  });
}

export function dataCloudResume() {
  return request.request({
    url: '/v1/data/cloud/resume',
    method: 'get',
  });
}

/** 观看进度同步：拉取合并（云端 history.json → 本地库） */
export function dataCloudProgressPull() {
  return request.request({
    url: '/v1/data/cloud/progress/pull',
    method: 'get',
  });
}

/** 观看进度同步：推送合并（本地库 + 云端合并后回传云端） */
export function dataCloudProgressPush() {
  return request.request({
    url: '/v1/data/cloud/progress/push',
    method: 'get',
  });
}

/** 观看进度同步状态：上次成功同步时间 + 本地历史中出现的设备数 */
export function dataCloudProgressStatus() {
  return request.request({
    url: '/v1/data/cloud/progress/status',
    method: 'get',
  });
}
