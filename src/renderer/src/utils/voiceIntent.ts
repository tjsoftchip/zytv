/**
 * 语音遥控意图解析：把 whisper 转写出的中文文本解析为可执行意图。
 * 规则表驱动（VOICE_INTENTS 可扩展），按序首个命中生效；
 * "播放/搜索 xxx" 这类带载荷的意图提取剩余文本作为 query。
 */

export type IVoiceIntentKind =
  | 'play' // 播放 xxx（搜索并播第一个结果）
  | 'search' // 搜索 xxx
  | 'pause'
  | 'resume'
  | 'volumeUp'
  | 'volumeDown'
  | 'mute'
  | 'fullscreen' // 回全屏（小窗场景）
  | 'back'
  | 'home'
  | 'unknown';

export interface IVoiceIntent {
  kind: IVoiceIntentKind;
  /** play/search 的载荷（歌名/片名/关键词） */
  query?: string;
  /** 原始识别文本（确认列表回显） */
  raw: string;
}

interface IVoiceIntentRule {
  kind: IVoiceIntentKind;
  /** 触发前缀（命中后剩余文本作为 query；带载荷意图用） */
  prefixes?: string[];
  /** 无载荷意图的关键词（contains 匹配） */
  keywords?: string[];
}

export const VOICE_INTENTS: IVoiceIntentRule[] = [
  { kind: 'pause', keywords: ['暂停', '停止', '停一下'] },
  { kind: 'resume', keywords: ['继续', '恢复', '接着播'] },
  { kind: 'play', prefixes: ['播放', '放一首', '放个', '来一首', '我要看', '我要听', '打开'] },
  { kind: 'search', prefixes: ['搜索', '查找', '搜一下', '找一下', '找找'] },
  { kind: 'volumeUp', keywords: ['大声点', '音量调高', '调大音量', '声音大点', '音量大点'] },
  { kind: 'volumeDown', keywords: ['小声点', '音量调低', '调小音量', '声音小点', '音量小点'] },
  { kind: 'mute', keywords: ['静音', '闭嘴', '关声音'] },
  { kind: 'fullscreen', keywords: ['全屏', '大屏'] },
  { kind: 'back', keywords: ['返回', '退出去', '退出播放', '返回上一页'] },
  { kind: 'home', keywords: ['首页', '回主页', '回首页'] },
];

/** 规范化：去空白与句尾标点 */
const normalize = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/[。.!！?？,，、]+$/g, '')
    .trim();

/** 解析识别文本 → 意图（无命中返回 unknown，UI 走确认列表兜底） */
export const parseVoiceIntent = (text: string): IVoiceIntent => {
  const raw = text;
  const input = normalize(text);
  if (!input) return { kind: 'unknown', raw };

  for (const rule of VOICE_INTENTS) {
    // 无载荷意图：关键词包含
    if (rule.keywords?.some((kw) => input.includes(kw))) {
      return { kind: rule.kind, raw };
    }
    // 带载荷意图：前缀开头，剩余为 query
    for (const prefix of rule.prefixes ?? []) {
      if (input.startsWith(prefix)) {
        const query = input.slice(prefix.length).trim();
        return { kind: rule.kind, query: query || undefined, raw };
      }
    }
  }
  return { kind: 'unknown', raw };
};

/** 意图的用户可读描述（确认列表/OSD 展示） */
export const intentLabel = (
  intent: IVoiceIntent,
  t: (key: string, args?: Record<string, unknown>) => string,
): string => {
  const key = `pages.ktv.voice.intent.${intent.kind}`;
  const label = t(key);
  if (intent.kind === 'play' || intent.kind === 'search') {
    return t('pages.ktv.voice.intent.withQuery', { action: label, query: intent.query ?? '' });
  }
  return label;
};
