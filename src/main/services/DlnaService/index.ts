import { Buffer } from 'node:buffer';
import { createSocket } from 'node:dgram';

import { loggerService } from '@logger';
import { getLanAddresses } from '@main/utils/ip';
import { request } from '@main/utils/request';
import { getTimeout } from '@main/utils/tool';
import { PORT } from '@shared/config/env';
import { LOG_MODULE } from '@shared/config/logger';
import { isHttp } from '@shared/modules/validate';
import type { IDlnaAction, IDlnaCastPayload, IDlnaDevice, IDlnaStatus, IDlnaTransportState } from '@shared/types/dlna';

const logger = loggerService.withContext(LOG_MODULE.DLNA);

const SSDP_ADDR = '239.255.255.250';
const SSDP_PORT = 1900;
const AVT_NS = 'urn:schemas-upnp-org:service:AVTransport:1';
/** SSDP 搜索目标：两代 MediaRenderer 设备类型（部分固件只应答其中之一） */
const SSDP_ST_LIST = ['urn:schemas-upnp-org:device:MediaRenderer:1', 'urn:schemas-upnp-org:device:MediaRenderer:2'];
/** 单轮 M-SEARCH 收包窗口 */
const SEARCH_WINDOW_MS = 2500;
/** SOAP 请求超时 */
const SOAP_TIMEOUT_MS = 6000;

/** 提取 XML 标签文本（兼容命名空间前缀），未命中返回空串 */
const tagText = (xml: string, tag: string): string => {
  const m = new RegExp(`<(?:[\\w-]+:)?${tag}[^>]*>([^<]*)`).exec(xml);
  return (m?.[1] ?? '').trim();
};

const xmlEscape = (text: string): string =>
  String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** 'H:MM:SS' / 'MM:SS' → 秒；无效返回 0 */
const timeToSeconds = (value: string): number => {
  if (!value) return 0;
  const parts = value.split(':').map((p) => Number.parseFloat(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reverse().reduce((acc, n, idx) => acc + n * 60 ** idx, 0);
};

class DlnaService {
  private static instance: DlnaService;

  /** 当前投屏会话 */
  private device: IDlnaDevice | null = null;

  private constructor() {}

  public static getInstance(): DlnaService {
    if (!DlnaService.instance) {
      DlnaService.instance = new DlnaService();
    }
    return DlnaService.instance;
  }

  /** 局域网访问基地址（流代理端点用） */
  private lanBase(): string {
    const ip = getLanAddresses()[0] || '127.0.0.1';
    const port = String(PORT ?? 9978);
    return `http://${ip}:${port}`;
  }

  /** 上游直链转为本机局域网流代理地址（注入 headers，支持 Range） */
  public buildStreamUrl(url: string, headers?: Record<string, any>): string | null {
    if (!isHttp(url)) return null;
    const u = Buffer.from(url, 'utf8').toString('base64url');
    const hasHeaders = headers && Object.keys(headers).length > 0;
    const h = hasHeaders ? Buffer.from(JSON.stringify(headers), 'utf8').toString('base64url') : '';
    return `${this.lanBase()}/dlna/stream?u=${u}${h ? `&h=${h}` : ''}`;
  }

  /**
   * SSDP M-SEARCH 发现局域网 MediaRenderer。
   * 同时搜索 AVTransport 1.0/2.0 两代 ST；部分固件只应答其中之一。
   */
  public async search(timeoutMs: number = SEARCH_WINDOW_MS): Promise<IDlnaDevice[]> {
    const locations = await this.msearch(timeoutMs);
    const settled = await Promise.allSettled(locations.map((loc) => this.describeRenderer(loc)));
    const devices = settled
      .filter((r): r is PromiseFulfilledResult<IDlnaDevice> => r.status === 'fulfilled' && !!r.value)
      .map((r) => r.value);

    // 同一物理设备可能同时应答两个 ST：按 controlUrl 去重
    const unique = new Map<string, IDlnaDevice>();
    for (const device of devices) unique.set(device.controlUrl, device);

    logger.info(`DLNA search done: ${unique.size} renderer(s) found`);
    return [...unique.values()];
  }

  private msearch(timeoutMs: number): Promise<string[]> {
    return new Promise((resolve) => {
      const found = new Set<string>();
      const socket = createSocket({ type: 'udp4', reuseAddr: true });
      let timer: NodeJS.Timeout | undefined;

      const finish = (): void => {
        if (timer) clearTimeout(timer);
        try {
          socket.close();
        } catch {
          /* 已关闭 */
        }
        resolve([...found]);
      };

      socket.on('error', finish);
      socket.on('message', (buf) => {
        const line = buf
          .toString()
          .split('\n')
          .find((l) => /^LOCATION:/i.test(l));
        const location = line?.slice(line.indexOf(':') + 1).trim();
        if (location) found.add(location);
      });

      socket.bind(() => {
        for (const st of SSDP_ST_LIST) {
          const packet = [
            'M-SEARCH * HTTP/1.1',
            `HOST: ${SSDP_ADDR}:${SSDP_PORT}`,
            'MAN: "ssdp:discover"',
            'MX: 2',
            `ST: ${st}`,
            '',
            '',
          ].join('\r\n');
          socket.send(packet, SSDP_PORT, SSDP_ADDR);
        }
      });

      timer = setTimeout(finish, Math.max(timeoutMs, 800));
    });
  }

  /** 拉取设备描述 XML 并解析出名称与 AVTransport controlURL；非渲染设备返回 null */
  private async describeRenderer(location: string): Promise<IDlnaDevice | null> {
    try {
      const { data } = await request.request({
        url: location,
        method: 'GET',
        timeout: getTimeout(SOAP_TIMEOUT_MS),
      });
      const xml = typeof data === 'string' ? data : String(data ?? '');

      const controlUrlRaw = this.parseAvTransportControlUrl(xml);
      if (!controlUrlRaw) return null;

      const controlUrl = new URL(controlUrlRaw, location).toString();
      const id = tagText(xml, 'UDN') || controlUrl;
      const name = tagText(xml, 'friendlyName') || tagText(xml, 'modelName') || 'Unknown Device';
      const model = tagText(xml, 'modelName') || undefined;

      return { id, name, model, controlUrl };
    } catch (error) {
      logger.debug(`Describe device failed (${location}): ${(error as Error).message}`);
      return null;
    }
  }

  /** 在 <service> 分块里定位 AVTransport 的 controlURL */
  private parseAvTransportControlUrl(xml: string): string {
    const chunks = xml.split(/<service>/i).slice(1);
    for (const chunk of chunks) {
      if (!/urn:schemas-upnp-org:service:AVTransport/i.test(chunk)) continue;
      const url = /<(?:[\w-]+:)?controlURL[^>]*>([^<]+)/i.exec(chunk)?.[1]?.trim();
      if (url) return url;
    }
    return '';
  }

  /** AVTransport SOAP 调用，返回响应文本（失败抛错由调用方决定降级） */
  private async avt(device: IDlnaDevice, action: string, body: string): Promise<string> {
    const envelope =
      '<?xml version="1.0" encoding="utf-8"?>' +
      '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
      `<s:Body><u:${action} xmlns:u="${AVT_NS}">${body}</u:${action}></s:Body></s:Envelope>`;

    const { data } = await request.request({
      url: device.controlUrl,
      method: 'POST',
      timeout: getTimeout(SOAP_TIMEOUT_MS),
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPACTION: `"${AVT_NS}#${action}"`,
        Connection: 'close',
      },
      data: envelope,
    });
    return typeof data === 'string' ? data : String(data ?? '');
  }

  /** 投屏：SetAVTransportURI + Play。url 为原始直链，内部转为局域网流代理地址 */
  public async cast(payload: IDlnaCastPayload): Promise<boolean> {
    const device = await this.resolveDevice(payload.deviceId);
    if (!device) {
      logger.warn(`DLNA cast failed: device ${payload.deviceId} not reachable`);
      return false;
    }

    const streamUrl = this.buildStreamUrl(payload.url, payload.headers);
    if (!streamUrl) {
      logger.warn(`DLNA cast failed: invalid media url`);
      return false;
    }

    const title = xmlEscape(payload.title || 'zyfun');
    const didl =
      '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
      'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">' +
      '<item id="0" parentID="-1" restricted="0">' +
      `<dc:title>${title}</dc:title>` +
      '<upnp:class>object.item.videoItem.movie</upnp:class>' +
      '</item></DIDL-Lite>';

    await this.avt(device, 'Stop', '<InstanceID>0</InstanceID>').catch(() => {});
    await this.avt(
      device,
      'SetAVTransportURI',
      `<InstanceID>0</InstanceID><CurrentURI>${xmlEscape(streamUrl)}</CurrentURI>` +
        `<CurrentURIMetaData>${xmlEscape(didl)}</CurrentURIMetaData>`,
    );
    await this.avt(device, 'Play', '<InstanceID>0</InstanceID><Speed>1</Speed>');

    this.device = device;
    logger.info(`DLNA casting to "${device.name}": ${payload.title || streamUrl}`);
    return true;
  }

  /** 按 id 匹配当前会话设备；不匹配时重新搜索定位 */
  private async resolveDevice(deviceId: string): Promise<IDlnaDevice | null> {
    if (this.device?.id === deviceId || this.device?.controlUrl === deviceId) return this.device;
    const devices = await this.search();
    return devices.find((d) => d.id === deviceId || d.controlUrl === deviceId) ?? null;
  }

  public async control(action: IDlnaAction): Promise<boolean> {
    if (!this.device) return false;
    try {
      if (action === 'toggle') {
        const { state } = await this.status();
        return await this.control(state === 'PLAYING' ? 'pause' : 'play');
      }
      const body = action === 'play' ? '<InstanceID>0</InstanceID><Speed>1</Speed>' : '<InstanceID>0</InstanceID>';
      await this.avt(this.device, action.toUpperCase(), body);
      return true;
    } catch (error) {
      logger.warn(`DLNA control ${action} failed: ${(error as Error).message}`);
      return false;
    }
  }

  public async status(): Promise<IDlnaStatus> {
    if (!this.device) {
      return { connected: false, state: 'NO_MEDIA_PRESENT', position: 0, duration: 0 };
    }
    try {
      const [transport, position] = await Promise.all([
        this.avt(this.device, 'GetTransportInfo', '<InstanceID>0</InstanceID>'),
        this.avt(this.device, 'GetPositionInfo', '<InstanceID>0</InstanceID>'),
      ]);
      const state = (tagText(transport, 'CurrentTransportState') || 'UNKNOWN') as IDlnaTransportState;
      return {
        connected: true,
        device: this.device,
        state,
        position: timeToSeconds(tagText(position, 'RelTime')),
        duration: timeToSeconds(tagText(position, 'TrackDuration')),
      };
    } catch (error) {
      logger.debug(`DLNA status failed: ${(error as Error).message}`);
      return { connected: true, device: this.device, state: 'UNKNOWN', position: 0, duration: 0 };
    }
  }
}

export const dlnaService = DlnaService.getInstance();
