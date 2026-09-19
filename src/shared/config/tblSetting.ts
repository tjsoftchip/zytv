import type { IAigcProviderType, IPlayerType, IRecAssociationType, IRecHotType, ISnifferType } from '../config/setting';
import type { ITheme } from '../config/theme';
import { USER_AGENT } from '../config/userAgent';
import type { ILang } from '../locales';
import type { IMediaSource } from '../types/library';
import type { IMusicCustomSource, IMusicPlaylist } from '../types/music';

export const settingList = [
  { key: 'version', value: '3.4.1' },
  { key: 'disclaimer', value: false },
  { key: 'theme', value: 'system' },
  { key: 'lang', value: 'system' },
  { key: 'timeout', value: 10000 },
  { key: 'hot', value: 'kylive' },
  { key: 'association', value: 'douban' },
  { key: 'defaultAnalyze', value: '' },
  { key: 'defaultIptv', value: '' },
  { key: 'defaultSite', value: '' },
  {
    key: 'site',
    value: {
      searchMode: 'site',
      filterMode: false,
    },
  },
  {
    key: 'live',
    value: {
      ipMark: true,
      thumbnail: false,
      delay: false,
      epg: 'https://epg.112114.eu.org/?ch={name}&date={date}',
      logo: 'https://epg.112114.eu.org/logo/{name}.png',
      m3u: '',
    },
  },
  { key: 'bossKey', value: '' },
  { key: 'autoLaunch', value: false },
  { key: 'hardwareAcceleration', value: true },
  { key: 'dlnaReceiver', value: false },
  /** CEC/红外遥控（电视遥控器控制 TV 模式；Linux + /dev/input 输入设备） */
  { key: 'cec', value: false },
  {
    key: 'ua',
    value: USER_AGENT.PC_DARWIN_CHROME,
  },
  { key: 'proxy', value: { type: 'system', url: '', bypass: '' } },
  { key: 'dns', value: '' },
  { key: 'player', value: { type: 'artplayer', external: '' } },
  { key: 'sniffer', value: { type: 'cdp', url: '' } },
  {
    key: 'barrage',
    value: {
      url: '',
      id: 'name',
      key: 'danmuku',
      support: ['youku', 'qq', 'iqiyi', 'qiyi', 'letv', 'leshi', 'sohu', 'tudou', 'pptv', 'mgtv', 'imgo'],
      type: 1,
      text: 4,
      start: 0,
      color: 2,
    },
  },
  {
    key: 'cloud',
    value: {
      sync: false,
      type: 'webdav',
      url: 'https://dav.jianguoyun.com/dav/',
      username: '',
      password: '',
    },
  },
  { key: 'aigc', value: { type: 'openai', server: '', key: '', model: 'gpt-3.5-turbo' } },
  { key: 'musicSources', value: [] },
  { key: 'musicPlaylists', value: [] },
  { key: 'mediaSources', value: [] },
  { key: 'ktvLibraryPath', value: '' },
  { key: 'zoom', value: 1 },
  { key: 'debug', value: false },
  {
    key: 'parental',
    value: {
      enabled: false,
      pinHash: '',
      failCount: 0,
      failUntil: 0,
      dailyLimitMinutes: 0,
      allowedSites: [] as string[],
    },
  },
] as const;

export const settingObj: ISetting = settingList.reduce(
  (acc, { key, value }) => ({ ...acc, [key]: value }),
  {} as ISetting,
);

export type ISettingKey = (typeof settingList)[number]['key'];

export const settingKeys: ISettingKey[] = settingList.map((item) => item.key);

export interface ISetting {
  version: string;
  disclaimer: boolean;
  theme: ITheme;
  lang: ILang;
  timeout: number;
  hot: IRecHotType;
  association: IRecAssociationType;
  defaultAnalyze: string;
  defaultIptv: string;
  defaultSite: string;
  site: {
    searchMode: string;
    filterMode: boolean;
  };
  live: {
    ipMark: boolean;
    thumbnail: boolean;
    delay: boolean;
    epg: string;
    logo: string;
    m3u: string;
  };
  bossKey: string;
  autoLaunch: boolean;
  hardwareAcceleration: boolean;
  /** CEC/红外遥控开关（Linux + /dev/input 输入设备；TV 模式遥控器控制） */
  cec: boolean;
  ua: string;
  proxy: {
    type: string;
    url: string;
    bypass: string;
  };
  dns: string;
  player: {
    type: IPlayerType;
    external: string;
  };
  sniffer: {
    type: ISnifferType;
    url: string;
  };
  barrage: {
    url: string;
    id: string;
    key: string;
    support: string[];
    type: number;
    text: number;
    start: number;
    color: number;
  };
  cloud: {
    sync: boolean;
    type: 'webdav' | 'icloud';
    url: string;
    username: string;
    password: string;
  };
  aigc: {
    type: IAigcProviderType;
    server: string;
    key: string;
    model: string;
  };
  /** 自定义音乐聚合源列表（musicfree 插件 / userApi 脚本 / http，设置页"音乐"分区管理） */
  musicSources: IMusicCustomSource[];
  /** 自定义歌单（用户收藏；KV 存 tbl_setting，免迁移建表） */
  musicPlaylists: IMusicPlaylist[];
  /** 本地影视库媒体源列表（KV 存 tbl_setting；每源扫描入库带 siteId=源 id，见 @shared/types/library） */
  mediaSources: IMediaSource[];
  /** KTV 曲库目录（下载歌曲存入此目录供 KTV 播放；空则不自动下载） */
  ktvLibraryPath: string;
  zoom: number;
  debug: boolean;
  /** 家长控制/儿童模式（PIN 哈希存 tbl_setting；规则随云备份同步，见 ParentalService） */
  parental: {
    enabled: boolean;
    pinHash: string;
    failCount: number;
    failUntil: number;
    dailyLimitMinutes: number;
    allowedSites: string[];
  };
}

export type ISetupKey = 'disclaimer' | 'theme' | 'lang' | 'bossKey' | 'player' | 'barrage' | 'timeout' | 'debug';

export const setupKeys: ISetupKey[] = [
  'disclaimer',
  'theme',
  'lang',
  'bossKey',
  'player',
  'barrage',
  'timeout',
  'debug',
];

export type ISetup = Pick<ISetting, ISetupKey>;

export const setupList = settingList.filter((item) => setupKeys.includes(item.key as ISetupKey));

export const setupObj = setupList.reduce((acc, { key, value }) => ({ ...acc, [key]: value }), {} as ISetup);
