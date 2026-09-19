import { loggerService } from '@logger';
import { dbService } from '@main/services/DbService';
import NotificationService from '@main/services/NotificationService';
import { windowService } from '@main/services/WindowService';
import { LOG_MODULE } from '@shared/config/logger';

const logger = loggerService.withContext(LOG_MODULE.APP_SERVICE);

/** 默认检测间隔 2h；单轮单条请求间隔，避免 CMS 站点瞬时限流 */
const DEFAULT_CHECK_INTERVAL_MS = 2 * 60 * 60 * 1000;
const PER_ITEM_DELAY_MS = 1500;
/** 距上次检测不足该时间（2h）的订阅项本轮跳过 */
const MIN_CHECK_GAP_MS = 2 * 60 * 60 * 1000;

/**
 * 追剧订阅定时检测：周期性对订阅项拉取 CMS 详情，比对总集数。
 * siteSource 即 CMS 站点 uuid（与渲染层 fetchCmsDetail 一致），复用 adapter() 直连站点。
 * 检测结果仅更新 totalIndex/lastCheckAt；提醒呈现（通知/横幅）由调用方按 totalIndex>lastIndex 判断。
 */
class SubscribeService {
  private timer: NodeJS.Timeout | null = null;
  private checking = false;

  start(intervalMs: number = DEFAULT_CHECK_INTERVAL_MS): void {
    if (this.timer) return;
    // 启动后延迟 30s 首检，避开启动高峰
    this.timer = setTimeout(() => {
      void this.checkAll();
      this.timer = setInterval(() => void this.checkAll(), intervalMs);
      this.timer.unref?.();
    }, 30_000);
    this.timer.unref?.();
    logger.info(`Subscribe checker started (interval=${Math.round(intervalMs / 1000)}s)`);
  }

  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** 全量检测一轮：逐条拉详情比对集数；单条失败不影响其余 */
  public async checkAll(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      const { list: subs } = await dbService.subscribe.page(1, 100);
      const now = Date.now();

      for (const sub of subs) {
        if (now - (sub.lastCheckAt ?? 0) < MIN_CHECK_GAP_MS) continue;
        try {
          await this.checkOne(sub.siteSource, sub.videoId);
        } catch (error) {
          logger.warn(`Subscribe check failed (${sub.siteSource}/${sub.videoId}): ${(error as Error).message}`);
        }
        await new Promise((r) => setTimeout(r, PER_ITEM_DELAY_MS));
      }
    } catch (error) {
      logger.warn(`Subscribe checkAll failed: ${(error as Error).message}`);
    } finally {
      this.checking = false;
    }
  }

  /** 单条检测：拉 CMS 详情取最大集数，大于已知 totalIndex 时更新 */
  public async checkOne(siteSource: string, videoId: string): Promise<number> {
    const { adapter } = await import('../FastifyService/routes/v1/film/cms/utils/cache');
    const ins = await adapter(siteSource);
    const resp = await ins.detail({ ids: videoId });

    const video = (Array.isArray(resp?.list) ? resp.list : []).find((v) => String(v.vod_id) === String(videoId));
    if (!video) return 0;

    // 集数取所有播放源的最大集数（vod_episode: 源名 → 集列表）
    const episodeLists = Object.values(video.vod_episode ?? {}) as Array<Array<{ text?: string }>>;
    let maxIndex = 0;
    for (const list of episodeLists) {
      maxIndex = Math.max(maxIndex, Array.isArray(list) ? list.length : 0);
    }

    const [sub] = await dbService.subscribe.getByField({ siteSource, videoId });
    if (!sub) return maxIndex;

    // 发现更新（且未关闭提醒）时弹系统通知
    if (maxIndex > (sub.totalIndex ?? 0) && sub.notifyEnabled) {
      this.notifyUpdate(sub.videoName ?? '', maxIndex);
    }

    await dbService.subscribe.update([sub.id], {
      totalIndex: Math.max(maxIndex, sub.totalIndex ?? 0),
      lastCheckAt: Date.now(),
    } as never);
    return maxIndex;
  }

  /** 系统通知：追剧更新（点击唤起主窗口） */
  private notifyUpdate(name: string, total: number): void {
    try {
      const win = windowService.getWindow('main') ?? windowService.getAllWindows()[0];
      if (!win) return;
      const notificationService = new NotificationService(win);
      void notificationService.sendNotification({
        id: `subscribe-update-${name}-${total}`,
        type: 'info',
        title: '追剧更新',
        message: name ? `《${name}》已更新到 ${total} 集` : `追剧已更新到 ${total} 集`,
        timestamp: Date.now(),
        source: 'update',
        channel: 'system',
      });
    } catch (error) {
      logger.warn(`Subscribe notify failed: ${(error as Error).message}`);
    }
  }
}

export const subscribeService = new SubscribeService();
