import type { Socket } from 'node:dgram';
import { createSocket } from 'node:dgram';

import { loggerService } from '@logger';
import { configManager } from '@main/services/ConfigManager';
import { getLanAddresses } from '@main/utils/ip';
import { APP_NAME, APP_VERSION } from '@shared/config/appInfo';
import { PORT } from '@shared/config/env';
import { LOG_MODULE } from '@shared/config/logger';
import type { FastifyInstance } from 'fastify';

const logger = loggerService.withContext(LOG_MODULE.DLNA);

const SSDP_ADDR = '239.255.255.250';
const SSDP_PORT = 1900;
const SSDP_ST = 'urn:schemas-upnp-org:device:MediaRenderer:1';
const AVT_NS = 'urn:schemas-upnp-org:service:AVTransport:1';
const RCS_NS = 'urn:schemas-upnp-org:service:RenderingControl:1';
const ALIVE_INTERVAL_MS = 30_000;

const esc = (text: unknown): string =>
  String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const fmtTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

const SOAP_OK =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
  '<s:Body>';

export interface IDlnaCastRequest {
  url: string;
  title: string;
}

/**
 * DLNA 收端（DMR，M2b-3）：
 * - SSDP 常驻监听 M-SEARCH 并应答（LOCATION → /dlna-receiver/device.xml），
 *   周期性 NOTIFY ssdp:alive 宣告，让手机/电视投屏 App 发现本机为可投设备；
 * - Fastify 挂设备/服务描述 XML + AVTransport/RenderingControl SOAP 控制端点
 *   （SetAVTransportURI/Play/Pause/Stop/Seek/音量）；
 * - 收到 SetAVTransportURI 后经 onCast 回调推给 TV 渲染层播放（由 ipc 接线）。
 */
class DlnaReceiverService {
  private static instance: DlnaReceiverService | null = null;
  private udn = `uuid:zyfun-dmr-${Math.random().toString(16).slice(2, 10)}`;
  private socket: Socket | null = null;
  private aliveTimer: NodeJS.Timeout | undefined;
  private started = false;
  /** 开关状态（设置页可实时切换）；attach 时读配置初始化 */
  private enabled = false;

  /** 投屏请求回调（由 main/ipc.ts 接线推给 renderer） */
  public onCast: ((payload: IDlnaCastRequest) => void) | null = null;

  /** 传输状态机 */
  private state: 'STOPPED' | 'PLAYING' | 'PAUSED' = 'STOPPED';
  private currentURI = '';
  private currentTitle = '';
  private currentDuration = 0;
  /** 暂停/切 URI 时记录的位置（秒）；播放中由 renderer 侧上报位置 */
  private position = 0;
  private volume = 60;

  public static getInstance(): DlnaReceiverService {
    if (!DlnaReceiverService.instance) {
      DlnaReceiverService.instance = new DlnaReceiverService();
    }
    return DlnaReceiverService.instance;
  }

  public getStatus(): { state: string; position: number; duration: number; title: string; volume: number } {
    return {
      state: this.state,
      position: this.position,
      duration: this.currentDuration,
      title: this.currentTitle,
      volume: this.volume,
    };
  }

  /** 由 renderer 播放进度回填（播放中位置） */
  public updatePosition(position: number, duration: number): void {
    if (Number.isFinite(position)) this.position = Math.max(0, position);
    if (Number.isFinite(duration) && duration > 0) this.currentDuration = duration;
  }

  private lanBase(): string {
    const ip = getLanAddresses()[0] || '127.0.0.1';
    const port = String(PORT ?? 9978);
    return `http://${ip}:${port}`;
  }

  private deviceLocation(): string {
    return `${this.lanBase()}/dlna-receiver/device.xml`;
  }

  /** 实时开关（设置页调用）：开启启动 SSDP 宣告，关闭退场并断开 */
  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) {
      this.start();
    } else {
      this.close();
    }
  }

  /** 注册 Fastify 路由（ready 前），并挂 onReady 启动 SSDP */
  public attach(fastify: FastifyInstance): void {
    this.enabled = configManager.dlnaReceiver;
    fastify.get('/dlna-receiver/device.xml', async (_req, reply) => {
      return reply.type('text/xml; charset="utf-8"').send(this.deviceXml());
    });
    fastify.get('/dlna-receiver/AVTransport/scpd.xml', async (_req, reply) => {
      return reply.type('text/xml; charset="utf-8"').send(this.avtScpd());
    });
    fastify.get('/dlna-receiver/RenderingControl/scpd.xml', async (_req, reply) => {
      return reply.type('text/xml; charset="utf-8"').send(this.rcsScpd());
    });
    fastify.post('/dlna-receiver/AVTransport/control', async (req, reply) => {
      const soapAction = String((req.headers as Record<string, string>).soapaction ?? '');
      const body = String(req.body ?? '');
      const result = this.handleAvt(soapAction, body);
      if (!result) return reply.code(500).send('Invalid action');
      return reply.type('text/xml; charset="utf-8"').send(result);
    });
    fastify.post('/dlna-receiver/RenderingControl/control', async (req, reply) => {
      const soapAction = String((req.headers as Record<string, string>).soapaction ?? '');
      const body = String(req.body ?? '');
      const result = this.handleRcs(soapAction, body);
      if (!result) return reply.code(500).send('Invalid action');
      return reply.type('text/xml; charset="utf-8"').send(result);
    });

    fastify.addHook('onReady', () => this.start());
  }

  public start(): void {
    if (this.started || !this.enabled) return;
    this.started = true;
    const socket = createSocket({ type: 'udp4', reuseAddr: true });
    this.socket = socket;

    socket.on('error', (err) => {
      logger.warn(`DMR SSDP error: ${err.message}`);
    });
    socket.on('message', (msg, rinfo) => {
      this.handleSsdMessage(msg.toString(), rinfo.address, rinfo.port);
    });
    socket.bind(SSDP_PORT, () => {
      socket.addMembership(SSDP_ADDR);
      socket.setBroadcast(true);
      logger.info(`DMR SSDP listening on ${SSDP_ADDR}:${SSDP_PORT}`);
      this.announce('ssdp:alive');
      this.aliveTimer = setInterval(() => this.announce('ssdp:alive'), ALIVE_INTERVAL_MS);
    });
  }

  public close(): void {
    this.started = false;
    if (this.aliveTimer) {
      clearInterval(this.aliveTimer);
      this.aliveTimer = undefined;
    }
    if (this.socket) {
      try {
        this.announce('ssdp:byebye');
      } catch {
        // 忽略
      }
      try {
        this.socket.close();
      } catch {
        // 忽略
      }
      this.socket = null;
    }
  }

  /** 周期宣告 / 退场宣告 */
  private announce(nts: 'ssdp:alive' | 'ssdp:byebye'): void {
    const socket = this.socket;
    if (!socket) return;
    const lines = [
      nts === 'ssdp:alive' ? 'NOTIFY * HTTP/1.1' : 'NOTIFY * HTTP/1.1',
      `HOST: ${SSDP_ADDR}:${SSDP_PORT}`,
      'NT: device',
      `NTS: ${nts}`,
      nts === 'ssdp:alive' ? `CACHE-CONTROL: max-age=60` : '',
      `LOCATION: ${this.deviceLocation()}`,
      `SERVER: ${APP_NAME}/${APP_VERSION} UPnP/1.0 zyfun-dmr/1.0`,
      `USN: ${this.udn}::${SSDP_ST}`,
      nts === 'ssdp:alive' ? `ST: ${SSDP_ST}` : '',
      '',
      '',
    ].filter(Boolean);
    socket.send(lines.join('\r\n'), SSDP_PORT, SSDP_ADDR);
  }

  /** M-SEARCH 应答 */
  private handleSsdMessage(msg: string, addr: string, port: number): void {
    const socket = this.socket;
    if (!socket) return;
    const first = msg.split('\r\n')[0] ?? '';
    if (!/^M-SEARCH\s/i.test(first)) return;
    if (!msg.includes(SSDP_ST) && !msg.includes('ssdp:all')) return;
    const lines = [
      'HTTP/1.1 200 OK',
      'CACHE-CONTROL: max-age=60',
      `LOCATION: ${this.deviceLocation()}`,
      `SERVER: ${APP_NAME}/${APP_VERSION} UPnP/1.0 zyfun-dmr/1.0`,
      'EXT:',
      `ST: ${SSDP_ST}`,
      `USN: ${this.udn}::${SSDP_ST}`,
      '',
      '',
    ];
    try {
      socket.send(lines.join('\r\n'), port, addr);
    } catch (err) {
      logger.debug(`DMR M-SEARCH respond failed: ${(err as Error).message}`);
    }
  }

  /* ---------------- XML 描述 ---------------- */

  private deviceXml(): string {
    const base = this.lanBase();
    return (
      '<?xml version="1.0"?>' +
      `<root xmlns="urn:schemas-upnp-org:device-1-0">` +
      `<specVersion><major>1</major><minor>0</minor></specVersion>` +
      `<device>` +
      `<deviceType>${SSDP_ST}</deviceType>` +
      `<friendlyName>${esc(APP_NAME)} 电视</friendlyName>` +
      `<manufacturer>zyfun</manufacturer>` +
      `<modelName>zyfun-dmr</modelName>` +
      `<UDN>${this.udn}</UDN>` +
      `<serviceList>` +
      `<service>` +
      `<serviceType>${AVT_NS}</serviceType>` +
      `<serviceId>urn:upnp-org:serviceId:AVTransport</serviceId>` +
      `<SCPDURL>/dlna-receiver/AVTransport/scpd.xml</SCPDURL>` +
      `<controlURL>/dlna-receiver/AVTransport/control</controlURL>` +
      `<eventSubURL>/dlna-receiver/AVTransport/event</eventSubURL>` +
      `</service>` +
      `<service>` +
      `<serviceType>${RCS_NS}</serviceType>` +
      `<serviceId>urn:upnp-org:serviceId:RenderingControl</serviceId>` +
      `<SCPDURL>/dlna-receiver/RenderingControl/scpd.xml</SCPDURL>` +
      `<controlURL>/dlna-receiver/RenderingControl/control</controlURL>` +
      `<eventSubURL>/dlna-receiver/RenderingControl/event</eventSubURL>` +
      `</service>` +
      `</serviceList>` +
      `<presentationURL>${base}/</presentationURL>` +
      `</device></root>`
    );
  }

  private avtScpd(): string {
    const actions = [
      'SetAVTransportURI',
      'Play',
      'Pause',
      'Stop',
      'Seek',
      'GetTransportInfo',
      'GetPositionInfo',
      'GetMediaInfo',
    ];
    return (
      `<?xml version="1.0"?>` +
      `<scpd xmlns="urn:schemas-upnp-org:service-1-0"><specVersion><major>1</major><minor>0</minor></specVersion>` +
      `<actionList>${actions.map((a) => `<action><name>${a}</name><argumentList/></action>`).join('')}</actionList>` +
      `<serviceStateTable/>` +
      `</scpd>`
    );
  }

  private rcsScpd(): string {
    return (
      '<?xml version="1.0"?>' +
      `<scpd xmlns="urn:schemas-upnp-org:service-1-0"><specVersion><major>1</major><minor>0</minor></specVersion>` +
      '<actionList>' +
      '<action><name>SetVolume</name><argumentList/></action>' +
      '<action><name>GetVolume</name><argumentList/></action>' +
      '<action><name>SetMute</name><argumentList/></action>' +
      '<action><name>GetMute</name><argumentList/></action>' +
      '</actionList>' +
      '<serviceStateTable/>' +
      '</scpd>'
    );
  }

  /* ---------------- SOAP 处理 ---------------- */

  private handleAvt(soapAction: string, body: string): string | null {
    const action = /#([A-Z]+)"/i.exec(soapAction)?.[1] ?? '';
    const arg = (tag: string): string => {
      const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`).exec(body);
      return m?.[1]?.trim() ?? '';
    };

    switch (action) {
      case 'SetAVTransportURI': {
        const uri = arg('CurrentURI');
        const meta = arg('CurrentURIMetaData');
        if (!uri) return null;
        this.currentURI = uri;
        this.currentTitle = /<dc:title>([^<]*)<\/dc:title>/.exec(meta)?.[1]?.trim() || '投屏内容';
        this.state = 'STOPPED';
        this.position = 0;
        this.currentDuration = 0;
        logger.info(`DMR receive cast: ${this.currentTitle} (${uri})`);
        this.onCast?.({ url: uri, title: this.currentTitle });
        return `${SOAP_OK}<u:SetAVTransportURIResponse xmlns:u="${AVT_NS}"></u:SetAVTransportURIResponse></s:Body></s:Envelope>`;
      }
      case 'Play':
        this.state = 'PLAYING';
        return `${SOAP_OK}<u:PlayResponse xmlns:u="${AVT_NS}"></u:PlayResponse></s:Body></s:Envelope>`;
      case 'Pause':
        this.state = 'PAUSED';
        return `${SOAP_OK}<u:PauseResponse xmlns:u="${AVT_NS}"></u:PauseResponse></s:Body></s:Envelope>`;
      case 'Stop':
        this.state = 'STOPPED';
        return `${SOAP_OK}<u:StopResponse xmlns:u="${AVT_NS}"></u:StopResponse></s:Body></s:Envelope>`;
      case 'Seek': {
        const target = arg('Target');
        const seconds = target.includes(':') ? this.timeToSeconds(target) : Number.parseFloat(target);
        if (Number.isFinite(seconds)) this.position = Math.max(0, seconds);
        return `${SOAP_OK}<u:SeekResponse xmlns:u="${AVT_NS}"></u:SeekResponse></s:Body></s:Envelope>`;
      }
      case 'GetTransportInfo':
        return (
          `${SOAP_OK}<u:GetTransportInfoResponse xmlns:u="${AVT_NS}">` +
          `<CurrentTransportState>${this.state}</CurrentTransportState>` +
          `<CurrentTransportStatus>OK</CurrentTransportStatus>` +
          `<CurrentSpeed>1</CurrentSpeed></u:GetTransportInfoResponse></s:Body></s:Envelope>`
        );
      case 'GetPositionInfo':
        return (
          `${SOAP_OK}<u:GetPositionInfoResponse xmlns:u="${AVT_NS}">` +
          `<Track>0</Track><RelTime>${fmtTime(this.position)}</RelTime>` +
          `<AbsTime>${fmtTime(this.position)}</AbsTime>` +
          `<TrackDuration>${fmtTime(this.currentDuration)}</TrackDuration>` +
          `<RelCount>0</RelCount><AbsCount>0</AbsCount>` +
          `</u:GetPositionInfoResponse></s:Body></s:Envelope>`
        );
      case 'GetMediaInfo':
        return (
          `${SOAP_OK}<u:GetMediaInfoResponse xmlns:u="${AVT_NS}">` +
          `<NrTracks>1</NrTracks><MediaDuration>${fmtTime(this.currentDuration)}</MediaDuration>` +
          `<CurrentURI>${esc(this.currentURI)}</CurrentURI>` +
          `<CurrentURIMetaData></CurrentURIMetaData><NextURI></NextURI><PlayMedium>NETWORK</PlayMedium>` +
          `</u:GetMediaInfoResponse></s:Body></s:Envelope>`
        );
      default:
        return null;
    }
  }

  private handleRcs(soapAction: string, body: string): string | null {
    const action = /#([A-Z]+)"/i.exec(soapAction)?.[1] ?? '';
    const arg = (tag: string): string => {
      const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`).exec(body);
      return m?.[1]?.trim() ?? '';
    };
    switch (action) {
      case 'SetVolume': {
        const v = Number.parseInt(arg('DesiredVolume'), 10);
        if (Number.isFinite(v)) this.volume = Math.min(100, Math.max(0, v));
        return `${SOAP_OK}<u:SetVolumeResponse xmlns:u="${RCS_NS}"></u:SetVolumeResponse></s:Body></s:Envelope>`;
      }
      case 'GetVolume':
        return (
          `${SOAP_OK}<u:GetVolumeResponse xmlns:u="${RCS_NS}">` +
          `<CurrentVolume>${this.volume}</CurrentVolume></u:GetVolumeResponse></s:Body></s:Envelope>`
        );
      case 'SetMute': {
        const mute = arg('DesiredMute') === '1' || arg('DesiredMute') === 'true';
        if (mute) this.volume = 0;
        return `${SOAP_OK}<u:SetMuteResponse xmlns:u="${RCS_NS}"></u:SetMuteResponse></s:Body></s:Envelope>`;
      }
      case 'GetMute':
        return (
          `${SOAP_OK}<u:GetMuteResponse xmlns:u="${RCS_NS}">` +
          `<CurrentMute>${this.volume === 0 ? '1' : '0'}</CurrentMute></u:GetMuteResponse></s:Body></s:Envelope>`
        );
      default:
        return null;
    }
  }

  private timeToSeconds(value: string): number {
    const parts = value.split(':').map((p) => Number.parseFloat(p));
    if (parts.some((n) => !Number.isFinite(n))) return 0;
    return parts.reverse().reduce((acc, n, idx) => acc + n * 60 ** idx, 0);
  }
}

export const dlnaReceiverService = DlnaReceiverService.getInstance();
