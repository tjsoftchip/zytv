import { networkInterfaces } from 'node:os';

import { request } from '@main/utils/request';
import { getIPInfo, isValidIP } from '@shared/modules/ip';

export type IIpVersion = 4 | 6 | -1;

export interface IIpInfo {
  ip: string;
  version: IIpVersion;
  valid: boolean;
}

export interface IIpLocation {
  country: string;
  region: string;
  city: string;
  isp: string;
  isChinaMainland: boolean;
}

export type IIp = IIpInfo & { location: Partial<IIpLocation> };

/**
 * Get external IP address
 * @param preferIPv6 Whether to prefer IPv6 address, default is true (prefer IPv6)
 * @returns IP address string, returns empty string on failure
 *
 * @see https://www.ipify.org
 * @see https://ip.sb/api
 * @see https://speed.cloudflare.com
 * @see https://ipapi.is
 */
export const getIP = async (preferIPv6: boolean = true): Promise<string> => {
  const urls = preferIPv6
    ? ['https://ipv6.icanhazip.com', 'https://ipv4.icanhazip.com']
    : ['https://ipv4.icanhazip.com', 'https://ipv6.icanhazip.com'];

  for (const url of urls) {
    try {
      const { data: resp } = await request.request({
        url,
        method: 'GET',
      });

      if (resp && typeof resp === 'string') {
        const ip = resp.trim();
        if (ip && isValidIP(ip)) {
          return ip;
        }
      }
    } catch {
      // ignore errors
    }
  }

  return '';
};

/**
 * 枚举本机局域网 IPv4 地址（排除回环/链路本地/虚拟容器常见无效项）。
 * 私有网段（10/172.16-31/192.168）排前，供"局域网访问地址"类提示使用。
 * 注意与 getIP 的区别：getIP 返回的是公网出口 IP，不能用于局域网设备互访。
 * @returns LAN IPv4 address list, empty when no usable NIC
 */
export const getLanAddresses = (): string[] => {
  const result = new Set<string>();

  for (const interfaces of Object.values(networkInterfaces())) {
    for (const item of interfaces ?? []) {
      if (item.family !== 'IPv4' || item.internal) continue;
      if (!isValidIP(item.address)) continue;
      // 排除链路本地地址（169.254.x.x，未连接/自分配，不可用于互访）
      if (item.address.startsWith('169.254.')) continue;
      result.add(item.address);
    }
  }

  const privateFirst = (ip: string): number => {
    if (ip.startsWith('192.168.') || ip.startsWith('10.')) return 0;
    if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(ip)) return 0;
    return 1;
  };

  return [...result].sort((a, b) => privateFirst(a) - privateFirst(b));
};

/**
 * Get location information for an IP address
 * @param ip IP address
 * @returns Location information
 */
export const getLocation = async (ip: string): Promise<Partial<IIpLocation>> => {
  if (!isValidIP(ip)) return {};

  try {
    const { data: resp } = await request.request({
      url: 'https://ip-scan.browserscan.net/sys/config/ip/get-visitor-ip',
      method: 'GET',
      params: { type: 'ip-api', ip },
    });

    const ipData = resp?.data?.ip_data;
    if (!ipData) return {};

    const country = ipData.country ?? '';

    const res = {
      country,
      region: ipData.region ?? '',
      city: ipData.city ?? '',
      isp: ipData.isp ?? '',
      isChinaMainland: country.toLowerCase() === 'cn',
    };
    return res;
  } catch {
    // ignore errors
  }

  return {};
};

/**
 * Get network information (including IP address and related information)
 * @param preferIPv6 Whether to prefer IPv6 address, default is true (prefer IPv6)
 * @returns IP information object
 */
export const getNetwork = async (preferIPv6: boolean = true): Promise<IIp> => {
  try {
    const ip = await getIP(preferIPv6);
    if (!ip) {
      return { ip: '', version: -1, valid: false, location: {} };
    }

    const location = await getLocation(ip);
    const info = getIPInfo(ip);
    return { ...info, location };
  } catch {
    return { ip: '', version: -1, valid: false, location: {} };
  }
};

export default {
  getIP,
  getLocation,
  getNetwork,
  getLanAddresses,
};
