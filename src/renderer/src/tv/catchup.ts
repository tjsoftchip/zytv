/**
 * 直播回看（catchup）URL 展开（M2b-4 纯逻辑层）。
 *
 * 服务端解析 M3U 时已把回看能力归一为 channel.playback 字段（格式 `${mode}-${source}`，
 * 见 FastifyService/routes/v1/live/utils/channel.ts 的 resolveCatchup）：
 *   - PLTV/TVOD 自动检测：`append-?playseek=${(b)yyyyMMddHHmmss}-${(e)yyyyMMddHHmmss}`
 *   - catchup-source 模板：`append-?playbackbegin=${(b)yyyyMMddHHmmss}&playbackend=${(e)yyyyMMddHHmmss}`
 *
 * 本模块把模板占位符展开为节目起止时间戳（yyyyMMddHHmmss），供 EPG 浮层"回看"触发。
 */

/** 解析 playback 字段：拆出 mode 与 source 模板 */
export function parseCatchupTemplate(playback: string): { mode: string; source: string } {
  const idx = playback.indexOf('-');
  if (idx < 0) return { mode: '', source: playback };
  return { mode: playback.slice(0, idx), source: playback.slice(idx + 1) };
}

/** Date → yyyyMMddHHmmss（本地时区，与模板语义一致） */
export function toCatchupStamp(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}` +
    `${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/**
 * 展开回看模板为具体 URL：把 ${(b)yyyyMMddHHmmss} / ${(e)yyyyMMddHHmmss} 等占位符
 * 替换为节目起止时间戳。模板未命中占位符时原样返回（无回看能力）。
 */
export function expandCatchupTemplate(template: string, start: Date, end: Date): string {
  const s = toCatchupStamp(start);
  const e = toCatchupStamp(end);
  return template.replace(/\$\{\(b\)yyyyMMddHHmmss\}/g, s).replace(/\$\{\(e\)yyyyMMddHHmmss\}/g, e);
}

/**
 * 生成回看播放地址：
 * - playback 为空 → 返回 ''（无回看能力）；
 * - source 模板展开后若已带 ? 则直接拼接在 api 后，否则用 ? 连接；
 * - mode=append（默认）即为追加查询参数的回看地址。
 */
export function buildCatchupUrl(api: string, playback: string | undefined, start: Date, end: Date): string {
  if (!playback || !api) return '';
  const { source } = parseCatchupTemplate(playback);
  if (!source) return '';
  const expanded = expandCatchupTemplate(source, start, end);
  if (expanded === source) return ''; // 模板不含占位符 → 无法回看
  const sep = expanded.startsWith('?') || expanded.startsWith('&') ? '' : '?';
  return `${api}${sep}${expanded}`;
}
