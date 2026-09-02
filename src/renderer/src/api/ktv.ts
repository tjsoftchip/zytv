import { apiRequest as request } from '@/utils/request';

/** KTV 曲库 */

export function ktvScan(doc: { dir: string; force?: boolean }) {
  return request.request({
    url: `/v1/ktv/scan`,
    method: 'post',
    data: doc,
    timeout: 0,
  });
}

export function fetchKtvSongs(doc: { pageNum?: number; pageSize?: number; kw?: string; analyzed?: boolean }) {
  return request.request({
    url: `/v1/ktv/songs`,
    method: 'get',
    params: doc,
  });
}

export function ktvAnalyze(doc: { hashes?: string[]; all?: boolean }) {
  return request.request({
    url: `/v1/ktv/analyze`,
    method: 'post',
    data: doc,
    timeout: 0,
  });
}

export function ktvCancelAnalysis(doc: { hashes?: string[]; all?: boolean }) {
  return request.request({
    url: `/v1/ktv/analysis/cancel`,
    method: 'post',
    data: doc,
  });
}

export function fetchKtvAnalysisStatus() {
  return request.request({
    url: `/v1/ktv/analysis`,
    method: 'get',
  });
}
