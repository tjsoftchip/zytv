import { Buffer } from 'node:buffer';
import { extname } from 'node:path';

import { loggerService } from '@logger';
import SMB2 from '@marsaud/smb2';
import { PREFIX_API } from '@shared/config/env';
import { LOG_MODULE } from '@shared/config/logger';
import { isJsonStr } from '@shared/modules/validate';
import type { ICmsCategory, ICmsParams, ICmsResultPromise, IConstructorOptions } from '@shared/types/cms';
import JSON5 from 'json5';

interface IExtConfig {
  /** SMB 服务器地址，如 192.168.1.100 */
  server: string;
  /** 共享名，如 videos */
  share: string;
  username?: string;
  password?: string;
  domain?: string;
  /** 起始目录，默认 \ */
  root?: string;
  /** 是否显示非视频文件 */
  showAll?: boolean;
}

interface ISmbFile {
  name: string;
  isDirectory: () => boolean;
}

const VIDEO_EXTENSIONS = [
  '.mp4',
  '.mkv',
  '.avi',
  '.mov',
  '.wmv',
  '.flv',
  '.webm',
  '.m4v',
  '.rmvb',
  '.rm',
  '.mpg',
  '.mpeg',
  '.ts',
  '.m2ts',
  '.3gp',
  '.ogv',
  '.asf',
];

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp'];

const FOLDER_PIC = 'https://img.alicdn.com/imgextra/i1/O1CN01rGJZac1Zn37NL70IT_!!6000000003238-2-tps-230-180.png';

const logger = loggerService.withContext(LOG_MODULE.FILM_CMS);

/** 兼容 Windows 反斜杠与 POSIX 斜杠的文件名提取 */
const smbBasename = (path: string): string => {
  const trimmed = path.replace(/[\\/]+$/, '');
  const parts = trimmed.split(/[\\/]/);
  return parts.at(-1) ?? path;
};

class T5SmbAdapter {
  private server: string = '';
  private share: string = '';
  private username: string = '';
  private password: string = '';
  private domain: string = '';
  private root: string = '\\';
  private showAll: boolean = false;
  private client: SMB2 | null = null;
  private streamApi: string = `${PREFIX_API}/v1/file/stream`;

  constructor(source: IConstructorOptions) {
    const ext = source.ext ?? '';
    if (isJsonStr(ext)) {
      const config = JSON5.parse(ext) as IExtConfig;
      this.server = (config.server || '').replace(/^\\\\|^\/|\/$/g, '');
      this.share = (config.share || '').replace(/^\\+|\/+$/g, '');
      this.username = config.username ?? '';
      this.password = config.password ?? '';
      this.domain = config.domain ?? '';
      this.root = this.normalizePath(config.root || '\\');
      this.showAll = config.showAll ?? false;
    }
  }

  async init(): ICmsResultPromise['init'] {
    if (!this.server || !this.share) {
      throw new Error('Invalid SMB server or share');
    }

    try {
      this.client = new SMB2({
        share: `\\\\${this.server}\\${this.share}`,
        username: this.username,
        password: this.password,
        domain: this.domain,
      });
    } catch (error) {
      logger.error('SMB client init failed', error as Error);
      throw error;
    }
  }

  async home(): ICmsResultPromise['home'] {
    return {
      class: [{ type_id: this.root, type_name: this.share }],
      filters: {},
    };
  }

  async homeVod(): ICmsResultPromise['homeVod'] {
    return { page: 1, pagecount: 0, total: 0, list: [] };
  }

  async category(doc: ICmsParams['category']): ICmsResultPromise['category'] {
    const { tid = '', page = 1 } = doc || {};
    const dirPath = this.normalizePath(tid || this.root);

    const items = await this.readDir(dirPath);
    return this.toList(items, dirPath, page);
  }

  async detail(doc: ICmsParams['detail']): ICmsResultPromise['detail'] {
    const { ids } = doc || {};
    const remotePath = this.normalizePath(ids || '');

    const stat = await this.stat(remotePath);
    if (!stat) return { page: 1, pagecount: 0, total: 0, list: [] };

    const isFolder = stat.isDirectory();
    const name = smbBasename(remotePath) || this.share;

    return {
      page: 1,
      pagecount: 1,
      total: 1,
      list: [
        {
          vod_id: remotePath,
          vod_name: name,
          vod_pic: this.getPic(remotePath, isFolder),
          vod_remarks: isFolder ? '' : extname(remotePath).toLowerCase(),
          vod_blurb: remotePath,
          vod_play_from: 'SMB',
          vod_play_url: `${name}$${this.playUrl(remotePath)}`,
          type_name: '',
        },
      ],
    };
  }

  async search(doc: ICmsParams['search']): ICmsResultPromise['search'] {
    const { wd, page = 1 } = doc || {};
    const keyword = (wd || '').toLowerCase();
    if (!keyword) return { page, pagecount: 0, total: 0, list: [] };

    const results: Array<{ path: string; isFolder: boolean }> = [];
    await this.walkSearch(this.root, keyword, results, 0);

    return this.toList(results, '', page);
  }

  async play(doc: ICmsParams['play']): ICmsResultPromise['play'] {
    const { play } = doc || {};
    return { parse: 0, url: play };
  }

  async action(_doc: ICmsParams['action']): ICmsResultPromise['action'] {
    return '';
  }

  async proxy(_doc: ICmsParams['proxy']): ICmsResultPromise['proxy'] {
    return [];
  }

  async runMain(_doc: ICmsParams['runMain']): ICmsResultPromise['runMain'] {
    return '';
  }

  private toList(items: Array<{ path: string; isFolder: boolean }>, basePath: string, page: number): ICmsCategory {
    const sorted = [...items].sort((a, b) => {
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      return a.path.localeCompare(b.path);
    });

    const prefixPath = this.withSlash(basePath);
    const list = sorted.map((item) => {
      const name = smbBasename(item.path) || item.path;

      return {
        vod_id: item.path,
        vod_name: name,
        vod_pic: this.getPic(item.path, item.isFolder),
        vod_remarks: item.isFolder ? '' : extname(item.path).toLowerCase(),
        vod_blurb: prefixPath,
        vod_tag: item.isFolder ? 'folder' : 'file',
      };
    });

    const pageSize = 30;
    const total = list.length;
    const pagecount = Math.ceil(total / pageSize);
    const start = (page - 1) * pageSize;
    const sliced = list.slice(start, start + pageSize);

    return { page, pagecount, total, list: sliced };
  }

  private async readDir(dirPath: string): Promise<Array<{ path: string; isFolder: boolean }>> {
    if (!this.client) return [];

    try {
      const entries = (await this.client.readdir(dirPath, { stats: true })) as unknown as ISmbFile[];
      const items: Array<{ path: string; isFolder: boolean }> = [];

      for (const entry of Array.isArray(entries) ? entries : []) {
        const name = entry.name;
        if (!name) continue;

        const isFolder = entry.isDirectory?.() ?? false;
        if (isFolder || this.showAll || this.isVideo(name)) {
          items.push({ path: this.joinPath(dirPath, name), isFolder });
        }
      }

      return items;
    } catch (error) {
      logger.warn(`SMB read directory failed: ${dirPath}`, error as Error);
      return [];
    }
  }

  private async walkSearch(
    dirPath: string,
    keyword: string,
    results: Array<{ path: string; isFolder: boolean }>,
    depth: number,
  ): Promise<void> {
    if (depth > 4 || !this.client) return;

    try {
      const entries = (await this.client.readdir(dirPath, { stats: true })) as unknown as ISmbFile[];
      for (const entry of Array.isArray(entries) ? entries : []) {
        const name = entry.name;
        if (!name) continue;

        const isFolder = entry.isDirectory?.() ?? false;
        const fullPath = this.joinPath(dirPath, name);
        const lowerName = name.toLowerCase();

        if (lowerName.includes(keyword) && (isFolder || this.showAll || this.isVideo(name))) {
          results.push({ path: fullPath, isFolder });
        }
        if (isFolder) await this.walkSearch(fullPath, keyword, results, depth + 1);
      }
    } catch {
      // ignore unreadable dirs
    }
  }

  private async stat(path: string): Promise<{ isDirectory: () => boolean } | null> {
    if (!this.client) return null;

    try {
      return await this.client.stat(path);
    } catch {
      return null;
    }
  }

  private playUrl(remotePath: string): string {
    const smbConfig = {
      server: this.server,
      share: this.share,
      username: this.username,
      password: this.password,
      domain: this.domain,
    };
    const encoded = encodeURIComponent(Buffer.from(JSON.stringify(smbConfig)).toString('base64'));

    return `${this.streamApi}?smb=${encoded}&smbPath=${encodeURIComponent(remotePath)}`;
  }

  private getPic(remotePath: string, isFolder: boolean): string {
    if (isFolder) return FOLDER_PIC;

    const ext = extname(remotePath).toLowerCase();
    return IMAGE_EXTENSIONS.includes(ext) ? this.playUrl(remotePath) : '';
  }

  private isVideo(name: string): boolean {
    return VIDEO_EXTENSIONS.includes(extname(name).toLowerCase());
  }

  private normalizePath(path: string): string {
    if (!path) return '\\';
    const trimmed = path.replace(/^\/+/, '').replace(/\\+/g, '\\');
    return trimmed.startsWith('\\') ? trimmed : `\\${trimmed}`;
  }

  private joinPath(dirPath: string, name: string): string {
    const base = this.withSlash(dirPath);
    return `${base}${name}`;
  }

  private withSlash(path: string): string {
    if (!path) return '\\';
    return path.endsWith('\\') ? path : `${path}\\`;
  }
}

export default T5SmbAdapter;
