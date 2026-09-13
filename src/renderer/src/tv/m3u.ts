import { bridge } from '@/utils/bridge';

import type { PlaySessionChannel } from './play';

/**
 * 解析本地 M3U/M3U8 播放列表文件 → PlaySessionChannel 数组。
 * 标准格式：#EXTINF 行含频道属性 → 下一非空行为 URL。
 * 仅 Electron 模式可用（bridge.readFile 读取本地文件）。
 */
export async function parseM3uFile(filePath: string): Promise<PlaySessionChannel[]> {
  if (!filePath) return [];
  try {
    const content = await bridge.readFile(filePath);
    if (!content) return [];
    return parseM3uContent(content);
  } catch {
    return [];
  }
}

/**
 * 解析 M3U 文本内容 → PlaySessionChannel 数组。
 * 处理格式：
 *   #EXTM3U ...
 *   #EXTINF:-1 tvg-name="天津卫视" tvg-logo="..." group-title="天津",天津卫视
 *   rtp://225.2.1.111:5000?fcc=...
 *   #EXTINF:...
 *   http://...
 *
 * 回看（catchup）：EXTINF 行可带 catchup/catchup-source 属性，归一为 playback 模板
 * （与服务端 resolveCatchup 一致，如 `?playseek=${(b)yyyyMMddHHmmss}-${(e)yyyyMMddHHmmss}`）；
 * URL 含 PLTV/TVOD 时按服务端同规则追加默认回看模板。
 */
export function parseM3uContent(content: string): PlaySessionChannel[] {
  const lines = content.split('\n');
  const channels: PlaySessionChannel[] = [];

  const CATCHUP = /.*catchup="(.+?)"/i;
  const CATCHUP_SOURCE = /.*catchup-source="(.+?)"/i;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!.trim();
    if (!line.startsWith('#EXTINF:')) {
      i++;
      continue;
    }

    // 从 EXTINF 行末尾提取频道名（逗号后最后一个字段）
    const nameMatch = line.match(/,(.+)$/);
    const name = nameMatch?.[1]?.trim() ?? '';
    if (!name) {
      i++;
      continue;
    }

    // 回看能力：catchup-source 模板（单频道）优先，其次内置 PLTV/TVOD 自动检测
    const catchupMode = (line.match(CATCHUP)?.[1]?.trim() ?? '') as string;
    const catchupSource = line.match(CATCHUP_SOURCE)?.[1]?.trim() ?? '';

    // 下一行是 URL（跳过空行和注释行）
    i++;
    while (i < lines.length) {
      const nextLine = lines[i]!.trim();
      if (!nextLine || nextLine.startsWith('#')) {
        i++;
        continue;
      }
      // 非空非注释行 = URL
      let playback = '';
      if (catchupMode && catchupSource) {
        playback = `${catchupMode}-${catchupSource}`;
      } else if (nextLine.includes('PLTV') || nextLine.includes('TVOD')) {
        playback = `append-?playseek=\${(b)yyyyMMddHHmmss}-\${(e)yyyyMMddHHmmss}`;
      }
      channels.push({ name, urls: [nextLine], playback });
      i++;
      break;
    }
  }

  return channels;
}
