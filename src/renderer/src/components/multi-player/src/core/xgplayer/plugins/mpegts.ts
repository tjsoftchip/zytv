/**
 * xgplayer mpegts 插件：裸 TS-over-HTTP 直播流（udpxy/IPTV 转发源）专用解码。
 *
 * xgplayer 官方插件生态没有 mpegts 插件（flv 插件底层是 flv.js，解不了 TS 容器），
 * 这里复用 multi-player 统一的 streamDecoder.customMpegts（mpegts.js）：
 * 在 beforePlayerInit 时把 mpegts.js 挂到 xgplayer 的 media 元素上接管播放。
 */
import { BasePlugin } from 'xgplayer';

import type { IMpegtsInstance } from '../../../types';
import { streamDecoder } from '../../../utils/stream-decoder';

class MpegtsPlugin extends BasePlugin {
  mpegts: IMpegtsInstance | null = null;

  beforePlayerInit() {
    const config = this.player.config;
    const mediaElem = this.player.media || this.player.video;
    if (!config.url) return;

    if (this.mpegts) {
      this.mpegts.destroy();
      this.mpegts = null;
    }

    // customMpegts 内部完成 attachMediaElement + load + play
    this.mpegts = streamDecoder.customMpegts(mediaElem as HTMLVideoElement, String(config.url || ''), {
      isLive: !!config.isLive,
      autoplay: !!config.autoplay,
      headers: config.headers,
    });
  }

  destroy() {
    this.mpegts?.destroy();
    this.mpegts = null;
  }
}

export default MpegtsPlugin;
