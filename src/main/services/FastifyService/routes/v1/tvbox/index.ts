import { loggerService } from '@logger';
import { dbService } from '@main/services/DbService';
import type { GateParams, GateQuery } from '@server/schemas/v1/tvbox';
import { GateParamsSchema, GateQuerySchema } from '@server/schemas/v1/tvbox';
import { LOG_MODULE } from '@shared/config/logger';
import type { ICmsInfo } from '@shared/types/cms';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import JSON5 from 'json5';

import { adapter } from '../film/cms/utils/cache';

const API_PREFIX = 'tvbox';

const logger = loggerService.withContext(LOG_MODULE.TVBOX_GATEWAY);

/** 从请求推导对外可访问的基地址（信任代理，含端口） */
const baseUrlOf = (req: FastifyRequest): string => `${req.protocol}://${req.hostname}`;

const gatePath = (base: string, uuid: string): string => `${base}/api/v1/${API_PREFIX}/gate/${uuid}`;

/** 详情条目统一字段：确保 vod_play_from/vod_play_url 存在（缺失时从 vod_episode 还原） */
const normalizeDetail = (item: ICmsInfo): ICmsInfo => {
  let playFrom = item.vod_play_from ?? '';
  let playUrl = item.vod_play_url ?? '';
  const episode = item.vod_episode && Object.keys(item.vod_episode).length ? item.vod_episode : {};

  if ((!playFrom || !playUrl) && Object.keys(episode).length) {
    playFrom = Object.keys(episode).join('$$$');
    playUrl = Object.keys(episode)
      .map((flag) => episode[flag].map((ep) => `${ep.text}$${ep.link}`).join('#'))
      .join('$$$');
  }

  return { ...item, vod_play_from: playFrom, vod_play_url: playUrl };
};

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  /**
   * TVBox 标准配置：把当前启用的影视源/解析源/直播频道以 TVBox 格式输出。
   * Android 端 TVBox/影视仓/OK 影视等 App 直接填该地址即可接入本机服务。
   */
  fastify.get(`/${API_PREFIX}/config`, async (req, reply) => {
    try {
      const base = baseUrlOf(req);

      const [sites, defaultSiteId, analyzes, defaultAnalyzeId] = await Promise.all([
        dbService.site.active(),
        dbService.setting.getValue('defaultSite'),
        dbService.analyze.active(),
        dbService.setting.getValue('defaultAnalyze'),
      ]);

      // 默认源排最前
      const orderedSites = [...sites].sort((a, b) => {
        if (a.id === defaultSiteId) return -1;
        if (b.id === defaultSiteId) return 1;
        return 0;
      });

      const orderedAnalyzes = [...analyzes].sort((a, b) => {
        if (a.id === defaultAnalyzeId) return -1;
        if (b.id === defaultAnalyzeId) return 1;
        return 0;
      });

      const config = {
        spider: '',
        sites: orderedSites.map((site) => ({
          key: site.key || site.id,
          name: site.name,
          type: 1,
          api: gatePath(base, site.id),
          searchable: site.search === false ? 0 : 1,
          quickSearch: 0,
          filterable: 1,
          ext: '',
        })),
        parses: orderedAnalyzes.map((item) => ({
          name: item.name,
          type: 0,
          url: item.api,
        })),
        flags: [...new Set(orderedAnalyzes.flatMap((item) => item.flag ?? []))],
        lives: [
          {
            name: 'zyfun直播',
            type: 0,
            url: `${base}/api/v1/${API_PREFIX}/live.txt`,
            epg: 'http://epg.51zmt.top:8000/api/diyp/',
          },
        ],
      };

      logger.debug(`TVBox config served: ${orderedSites.length} sites, ${orderedAnalyzes.length} parses`);

      return reply.code(200).header('content-type', 'application/json; charset=utf-8').send(config);
    } catch (error) {
      fastify.log.error(error);
      return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
    }
  });

  /**
   * mac cms json v1 兼容网关：把本应用聚合的任意类型站点（T0/T1/T3/T4 适配器）
   * 以 TVBox type=1 源的形态暴露。参数遵循 mac cms 惯例：
   * - 无 wd/ids/t：返回分类 class + filters
   * - t + pg：分类列表
   * - ids：详情（含播放信息）
   * - wd：搜索
   */
  fastify.get<{ Params: GateParams; Querystring: GateQuery }>(
    `/${API_PREFIX}/gate/:uuid`,
    {
      schema: { params: GateParamsSchema, querystring: GateQuerySchema },
    },
    async (req, reply) => {
      const { uuid } = req.params;
      const { ac, t = '', pg: rawPg = '1', wd = '', ids = '', ext = '{}' } = req.query || {};

      let page = Number.parseInt(String(rawPg));
      if (!Number.isFinite(page) || page < 1) page = 1;

      try {
        const ins = await adapter(uuid);
        const extendRaw = typeof ext === 'string' && ext.trim().startsWith('{') ? JSON5.parse(ext) : {};
        const extend = extendRaw && typeof extendRaw === 'object' ? (extendRaw as Record<string, string>) : {};

        // 详情
        if (ids) {
          const resp = await ins.detail({ ids });
          const list = (Array.isArray(resp?.list) ? resp.list : []).map(normalizeDetail);
          return reply
            .code(200)
            .header('content-type', 'application/json; charset=utf-8')
            .send({
              code: 1,
              page: Number(resp?.page) || 1,
              pagecount: Number(resp?.pagecount) || 1,
              total: Number(resp?.total) || list.length,
              list,
            });
        }

        // 搜索
        if (wd) {
          const resp = await ins.search({ wd, page });
          const list = Array.isArray(resp?.list) ? resp.list : [];
          return reply
            .code(200)
            .header('content-type', 'application/json; charset=utf-8')
            .send({
              code: 1,
              page: Number(resp?.page) || page,
              pagecount: Number(resp?.pagecount) || 0,
              total: Number(resp?.total) || list.length,
              list,
            });
        }

        // 分类列表
        if (t !== '') {
          const resp = await ins.category({ tid: t, page, extend });
          const list = Array.isArray(resp?.list) ? resp.list : [];
          return reply
            .code(200)
            .header('content-type', 'application/json; charset=utf-8')
            .send({
              code: 1,
              page: Number(resp?.page) || page,
              pagecount: Number(resp?.pagecount) || 0,
              total: Number(resp?.total) || list.length,
              list,
            });
        }

        // 首页：返回分类与筛选；ac=list 时客户端只要 class，跳过 homeVod 省一次上游请求
        const home = await ins.home();
        const wantHomeVod = ac !== 'list';
        const homeVod = wantHomeVod ? await ins.homeVod() : null;
        const list = wantHomeVod && Array.isArray(homeVod?.list) ? homeVod.list : [];
        return reply
          .code(200)
          .header('content-type', 'application/json; charset=utf-8')
          .send({
            code: 1,
            class: Array.isArray(home?.class) ? home.class : [],
            filters: home?.filters && Object.keys(home.filters).length ? home.filters : {},
            page: 1,
            pagecount: Number(homeVod?.pagecount) || 0,
            total: Number(homeVod?.total) || list.length,
            list,
          });
      } catch (error) {
        fastify.log.error(error);
        logger.warn(`TVBox gate failed for site ${uuid}: ${(error as Error).message}`);
        return reply.code(200).header('content-type', 'application/json; charset=utf-8').send({
          code: 1,
          page: 1,
          pagecount: 0,
          total: 0,
          list: [],
        });
      }
    },
  );

  /**
   * 直播源（TVBox live txt 格式）：按分组输出启用频道的播放地址。
   * 格式：`分组,#genre#` 声明分组；同名多线路用 # 连接。
   */
  fastify.get(`/${API_PREFIX}/live.txt`, async (_req, reply) => {
    try {
      const channels = await dbService.channel.all();

      const grouped = new Map<string, Map<string, string[]>>();
      for (const ch of channels) {
        const group = ch.group || '其他';
        if (!grouped.has(group)) grouped.set(group, new Map());
        const nameMap = grouped.get(group)!;
        const api = String(ch.api ?? '').trim();
        if (!api) continue;
        if (nameMap.has(ch.name)) nameMap.get(ch.name)!.push(api);
        else nameMap.set(ch.name, [api]);
      }

      const lines: string[] = [];
      for (const [group, nameMap] of grouped) {
        lines.push(`${group},#genre#`);
        for (const [name, urls] of nameMap) {
          lines.push(`${name},${urls.join('#')}`);
        }
      }

      return reply.code(200).header('content-type', 'text/plain; charset=utf-8').send(lines.join('\n'));
    } catch (error) {
      fastify.log.error(error);
      return reply.code(500).send((error as Error).message);
    }
  });
};

export default api;
