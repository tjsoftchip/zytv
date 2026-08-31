import { Buffer } from 'node:buffer';

import { loggerService } from '@logger';
import { dbService } from '@main/services/DbService';
import { dlnaService } from '@main/services/DlnaService';
import { LOG_MODULE } from '@shared/config/logger';
import { isHttp } from '@shared/modules/validate';
import type { ICmsInfo, ICmsInfoEpisode } from '@shared/types/cms';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

import { adapter } from '../../v1/film/cms/utils/cache';

const API_PREFIX = 'legacy';

const logger = loggerService.withContext(LOG_MODULE.LEGACY);

/**
 * 极简门户（老电视自带浏览器专用）：
 * 服务端渲染纯 HTML（零 JS、零外部资源、大字号深色底），
 * 路径 /legacy，靠查询参数在 站点 → 分类 → 列表 → 详情 → 播放 五级页面间导航。
 *
 * 说明：面向设备的静态页面不接入 vue-i18n，文案固定中文。
 */

const esc = (text: unknown): string =>
  String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const b64encode = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
const b64decode = (text: string): string => {
  try {
    return Buffer.from(text, 'base64url').toString('utf8');
  } catch {
    return '';
  }
};

const CSS = `
body{margin:0;background:#141414;color:#eee;font-size:22px;line-height:1.5;font-family:sans-serif}
.wrap{max-width:900px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:30px;margin:12px 0 20px}
h2{font-size:24px;margin:20px 0 12px;color:#bbb}
a{color:#6ea8ff;text-decoration:none;display:block;padding:14px 16px;margin:8px 0;background:#222;border-radius:10px;word-break:break-all}
a.sub{background:#1b1b1b;color:#ddd;font-size:19px;padding:10px 16px}
a.back{display:inline-block;background:transparent;border:2px solid #555;color:#ccc;padding:8px 18px;margin-bottom:16px}
a.on{border:2px solid #0052d9;color:#fff}
small{color:#999;font-size:16px}
p.tip{color:#aaa}
video{width:100%;max-height:70vh;background:#000;border-radius:10px;margin:12px 0}
form{margin:14px 0}
input{font-size:22px;padding:10px 12px;width:60%;background:#222;color:#eee;border:1px solid #444;border-radius:8px}
button{font-size:22px;padding:10px 22px;margin-left:8px;background:#0052d9;color:#fff;border:0;border-radius:8px}
.pager{overflow:hidden;margin-top:16px}
.pager a{display:inline-block;float:left;margin-right:12px}
`;

const page = (title: string, body: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
  `<title>${esc(title)}</title><style>${CSS}</style></head><body><div class="wrap">${body}</div></body></html>`;

const backLink = (href: string): string => `<a class="back" href="${esc(href)}">&lt; 返回</a>`;

/** 从 vod_play_from/vod_play_url 还原 分组→选集 结构（与 cms utils formatEpisode 同规则） */
const parseEpisodes = (item: ICmsInfo): Record<string, ICmsInfoEpisode[]> => {
  if (item.vod_episode && Object.keys(item.vod_episode).length) return item.vod_episode;
  const from = String(item.vod_play_from ?? '');
  const urls = String(item.vod_play_url ?? '');
  if (!from || !urls) return {};
  const groups = urls.split('$$$').map((group) =>
    group
      .split('#')
      .filter(Boolean)
      .map((ep) => {
        const idx = ep.indexOf('$');
        return idx >= 0 ? { text: ep.slice(0, idx) || '正片', link: ep.slice(idx + 1) } : { text: '正片', link: ep };
      }),
  );
  const result: Record<string, ICmsInfoEpisode[]> = {};
  from.split('$$$').forEach((flag, i) => {
    result[flag] = groups[i] ?? [];
  });
  return result;
};

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.get(`/${API_PREFIX}`, async (req: FastifyRequest, reply) => {
    reply.header('content-type', 'text/html; charset=utf-8');
    const q = req.query as Record<string, string | undefined>;
    const siteId = q.site ? String(q.site) : '';

    try {
      // ===== 播放页：解析直链；带 headers 的源自动走流代理管道 =====
      if (siteId && q.flag !== undefined && q.link !== undefined) {
        const flag = b64decode(String(q.flag));
        const link = b64decode(String(q.link));
        const name = b64decode(String(q.name ?? ''));
        if (!isHttp(link)) return page('播放', `<p class="tip">无效链接</p>${backLink('/legacy')}`);

        let src = link;
        try {
          const ins = await adapter(siteId);
          const res = await ins.play({ flag, play: link });
          const resolved = String(res?.url ?? '');
          if (isHttp(resolved)) {
            const headers = res?.headers && Object.keys(res.headers).length ? res.headers : undefined;
            src = headers ? (dlnaService.buildStreamUrl(resolved, headers) ?? resolved) : resolved;
          }
        } catch (error) {
          logger.warn(`Legacy play resolve failed: ${(error as Error).message}`);
        }

        const back = `/legacy?site=${encodeURIComponent(siteId)}${q.vid ? `&vid=${encodeURIComponent(String(q.vid))}` : ''}`;
        return page(
          name || '播放',
          `${backLink(back)}<h1>${esc(name)}</h1>` +
            `<video controls autoplay playsinline src="${esc(src)}"></video>` +
            `<p class="tip">若无法播放，可能是该源格式不被电视浏览器支持（如 HLS），建议换 MP4 直链源。</p>`,
        );
      }

      if (!siteId) {
        // ===== 首页：站点清单（默认源置顶） =====
        const [sites, defaultSiteId] = await Promise.all([
          dbService.site.active(),
          dbService.setting.getValue('defaultSite'),
        ]);
        const ordered = [...sites].sort((a, b) => (a.id === defaultSiteId ? -1 : b.id === defaultSiteId ? 1 : 0));
        const body = `<h1>影视门户</h1>${ordered
          .map((s) => `<a href="/legacy?site=${encodeURIComponent(s.id)}">${esc(s.name)}</a>`)
          .join('')}`;
        return page('影视门户', body || '<p class="tip">暂无可用影视源</p>');
      }

      const ins = await adapter(siteId);

      // ===== 详情页：选集列表 =====
      if (q.vid) {
        const resp = await ins.detail({ ids: String(q.vid) });
        const item = (resp?.list ?? [])[0];
        if (!item)
          return page('详情', `<p class="tip">未找到影片</p>${backLink(`/legacy?site=${encodeURIComponent(siteId)}`)}`);

        const episodes = parseEpisodes(item as ICmsInfo);
        const back = backLink(
          `/legacy?site=${encodeURIComponent(siteId)}${q.tid ? `&tid=${encodeURIComponent(String(q.tid))}` : ''}`,
        );
        const sections = Object.entries(episodes)
          .map(([flag, list]) => {
            const links = list
              .filter((ep) => isHttp(ep.link))
              .map(
                (ep) =>
                  `<a class="sub" href="/legacy?site=${encodeURIComponent(siteId)}&vid=${encodeURIComponent(String(item.vod_id))}` +
                  `&flag=${b64encode(flag)}&link=${b64encode(ep.link)}&name=${b64encode(`${item.vod_name} ${ep.text}`)}">${esc(ep.text)}</a>`,
              )
              .join('');
            return list.length ? `<h2>${esc(flag)}</h2>${links}` : '';
          })
          .join('');

        return page(
          String(item.vod_name),
          `${back}<h1>${esc(item.vod_name)}</h1>` +
            `<p class="tip">${esc(item.vod_remarks)}</p>${sections || '<p class="tip">无可播放的选集</p>'}`,
        );
      }

      // ===== 列表页：分类条目 / 首页推荐（空 tid）/ 搜索结果 =====
      if (q.tid !== undefined || q.wd !== undefined) {
        const pageNo = Math.max(Number.parseInt(String(q.page ?? '1')) || 1, 1);
        const wd = (q.wd ?? '').trim();
        const tid = String(q.tid ?? '');
        const resp = wd
          ? await ins.search({ wd, page: pageNo })
          : tid === ''
            ? await ins.homeVod()
            : await ins.category({ tid, page: pageNo });
        const list = Array.isArray(resp?.list) ? resp.list : [];
        const pagecount = Number(resp?.pagecount) || 1;

        const base = `/legacy?site=${encodeURIComponent(siteId)}&tid=${encodeURIComponent(tid)}${wd ? `&wd=${encodeURIComponent(wd)}` : ''}`;
        const items = list
          .map(
            (v) =>
              `<a href="/legacy?site=${encodeURIComponent(siteId)}&tid=${encodeURIComponent(tid)}&vid=${encodeURIComponent(String(v.vod_id))}">` +
              `${esc(v.vod_name)} <small>${esc(v.vod_remarks)}</small></a>`,
          )
          .join('');
        const pager = `<div class="pager">${
          pageNo > 1 ? `<a href="${base}&page=${pageNo - 1}">上一页</a>` : ''
        }<span style="padding:14px 4px">第 ${pageNo} / ${pagecount} 页</span>${
          pageNo < pagecount ? `<a href="${base}&page=${pageNo + 1}">下一页</a>` : ''
        }</div>`;
        const searchForm =
          `<form method="get" action="/legacy"><input type="hidden" name="site" value="${esc(siteId)}">` +
          `<input type="text" name="wd" value="${esc(wd)}" placeholder="搜索片名"><button type="submit">搜索</button></form>`;

        return page(
          wd ? `搜索：${wd}` : '分类',
          `${backLink(`/legacy?site=${encodeURIComponent(siteId)}`)}${searchForm}${
            items || '<p class="tip">暂无内容</p>'
          }${pager}`,
        );
      }

      // ===== 分类页 =====
      const home = await ins.home();
      const classes = Array.isArray(home?.class) ? home.class : [];
      const body =
        classes
          .map(
            (c) =>
              `<a href="/legacy?site=${encodeURIComponent(siteId)}&tid=${encodeURIComponent(String(c.type_id))}">${esc(c.type_name)}</a>`,
          )
          .join('') || '<p class="tip">该源无分类信息</p>';
      return page('分类', `${backLink('/legacy')}<h1>分类</h1>${body}`);
    } catch (error) {
      fastify.log.error(error);
      return page('出错了', `<p class="tip">${esc((error as Error).message)}</p>${backLink('/legacy')}`);
    }
  });
};

export default api;
