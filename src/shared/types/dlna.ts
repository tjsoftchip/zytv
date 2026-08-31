/**
 * DLNA 投屏（路线一：本程序作为 DMC 控制点，推流到局域网 MediaRenderer）
 */

/** 局域网内发现的 DLNA 渲染设备 */
export interface IDlnaDevice {
  /** 设备 UDN/描述 XML 生成的唯一标识 */
  id: string;
  /** 友好名称（展示用） */
  name: string;
  /** 型号（可选展示） */
  model?: string;
  /** AVTransport controlURL（绝对地址） */
  controlUrl: string;
}

export type IDlnaAction = 'play' | 'pause' | 'toggle' | 'stop';

/** 投屏请求载荷：原始直链 + 上游所需 headers，由主进程转成局域网流代理地址 */
export interface IDlnaCastPayload {
  deviceId: string;
  url: string;
  headers?: Record<string, any>;
  title?: string;
}

export type IDlnaTransportState =
  | 'PLAYING'
  | 'PAUSED_PLAYBACK'
  | 'STOPPED'
  | 'NO_MEDIA_PRESENT'
  | 'TRANSITIONING'
  | 'UNKNOWN';

export interface IDlnaStatus {
  /** 是否有活跃投屏会话 */
  connected: boolean;
  device?: IDlnaDevice;
  state: IDlnaTransportState;
  /** 当前播放位置（秒） */
  position: number;
  /** 总时长（秒） */
  duration: number;
}
