import { Buffer } from 'node:buffer';
import https from 'node:https';
import { basename, extname } from 'node:path';

import { loggerService } from '@logger';
import { PREFIX_API } from '@shared/config/env';
import { LOG_MODULE } from '@shared/config/logger';
import { isHttp, isJsonStr, isStrEmpty } from '@shared/modules/validate';
import type { ICmsCategory, ICmsParams, ICmsResultPromise, IConstructorOptions } from '@shared/types/cms';
import JSON5 from 'json5';
import type { FileStat, ResponseDataDetailed, SearchResult, WebDAVClient } from 'webdav';
import { createClient } from 'webdav';

interface IExtConfig {
  /** WebDAV 服务器地址，如 http://192.168.1.100:5244/dav */
  server: string;
  username?: string;
  password?: string;
  /** 起始目录，默认 / */
  root?: string;
  /** 是否显示非视频文件 */
  showAll?: boolean;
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

const toSize = (size: number): string => {
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  let sz = size || 0;
  let i = 0;
  while (sz >= 1024 && i < sizes.length - 1) {
    sz /= 1024;
    i++;
  }
  return `${sz.toFixed(2)} ${sizes[i]}`;
};

class T5WebdavAdapter {
  private server: string = '';
  private username: string = '';
  private password: string = '';
  private root: string = '/';
  private showAll: boolean = false;
  private client: WebDAVClient | null = null;
  private streamApi: string = `${PREFIX_API}/v1/file/stream`;

  constructor(source: IConstructorOptions) {
    const ext = source.ext ?? '';
    if (isJsonStr(ext)) {
      const config = JSON5.parse(ext) as IExtConfig;
      this.server = (config.server || '').replace(/\/+$/, '');
      this.username = config.username ?? '';
      this.password = config.password ?? '';
      this.root = config.root && !config.root.startsWith('/') ? `/${config.root}` : config.root || '/';
      this.showAll = config.showAll ?? false;
    }
  }

  async init(): ICmsResultPromise['init'] {
    if (!isHttp(this.server)) {
      throw new Error('Invalid WebDAV server url');
    }

    try {
      this.client = createClient(this.server, {
        username: this.username,
        password: this.password,
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        httpsAgent: new https.Agent({
          rejectUnauthorized: false,
        }),
      });
    } catch (error) {
      logger.error('WebDAV client init failed', error as Error);
      throw error;
    }
  }

  async home(): ICmsResultPromise['home'] {
    return {
      class: [{ type_id: this.root, type_name: basename(this.root) || 'WebDAV' }],
      filters: {},
    };
  }

  async homeVod(): ICmsResultPromise['homeVod'] {
    return { page: 1, pagecount: 0, total: 0, list: [] };
  }

  async category(doc: ICmsParams['category']): ICmsResultPromise['category'] {
    const { tid = '', page = 1 } = doc || {};
    const dirPath = tid || this.root;

    const items = await this.readDir(dirPath);
    return this.toList(items, dirPath, page);
  }

  async detail(doc: ICmsParams['detail']): ICmsResultPromise['detail'] {
    const { ids } = doc || {};
    const remotePath = ids || '';

    const stat = await this.stat(remotePath);
    if (!stat) return { page: 1, pagecount: 0, total: 0, list: [] };

    const isFolder = stat.type === 'directory';
    const name = basename(remotePath) || remotePath;

    return {
      page: 1,
      pagecount: 1,
      total: 1,
      list: [
        {
          vod_id: remotePath,
          vod_name: name,
          vod_pic: this.getPic(remotePath, isFolder),
          vod_remarks: isFolder ? '' : toSize(Number(stat.size) || 0),
          vod_blurb: remotePath,
          vod_play_from: 'WebDAV',
          vod_play_url: `${name}$${this.playUrl(remotePath)}`,
          type_name: '',
        },
      ],
    };
  }

  async search(doc: ICmsParams['search']): ICmsResultPromise['search'] {
    const { wd, page = 1 } = doc || {};
    const keyword = (wd || '').trim();
    if (isStrEmpty(keyword) || !this.client) {
      return { page, pagecount: 0, total: 0, list: [] };
    }

    let items: Array<{ path: string; isFolder: boolean }> = [];
    try {
      const resp = await this.client.search(this.root, { details: false });
      const payload = (resp as ResponseDataDetailed<SearchResult>)?.data ?? (resp as SearchResult);
      const results: FileStat[] = payload?.results ?? [];
      items = (Array.isArray(results) ? results : [])
        .filter((v) => v.filename && v.filename !== this.root)
        .filter((v) => this.showAll || v.type === 'directory' || this.isVideo(v.filename))
        .map((v) => ({ path: v.filename, isFolder: v.type === 'directory' }));
    } catch {
      // 服务器不支持 SEARCH 时回退为目录遍历
      items = await this.walkSearch(this.root, keyword, 0);
    }

    return this.toList(items, '', page);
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
      const name = basename(item.path) || item.path;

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
      const resp: Array<{ filename: string; type: string }> = await this.client.getDirectoryContents(dirPath);
      const items: Array<{ path: string; isFolder: boolean }> = [];

      for (const v of Array.isArray(resp) ? resp : []) {
        if (!v.filename || v.filename === dirPath) continue;

        const isFolder = v.type === 'directory';
        if (isFolder || this.showAll || this.isVideo(v.filename)) {
          items.push({ path: v.filename, isFolder });
        }
      }

      return items;
    } catch (error) {
      logger.warn(`WebDAV read directory failed: ${dirPath}`, error as Error);
      return [];
    }
  }

  private async walkSearch(
    dirPath: string,
    keyword: string,
    depth: number,
  ): Promise<Array<{ path: string; isFolder: boolean }>> {
    if (depth > 4 || !this.client) return [];

    const results: Array<{ path: string; isFolder: boolean }> = [];
    try {
      const resp: Array<{ filename: string; type: string }> = await this.client.getDirectoryContents(dirPath);
      for (const v of Array.isArray(resp) ? resp : []) {
        if (!v.filename || v.filename === dirPath) continue;

        const isFolder = v.type === 'directory';
        const name = basename(v.filename).toLowerCase();

        if (name.includes(keyword.toLowerCase()) && (isFolder || this.showAll || this.isVideo(v.filename))) {
          results.push({ path: v.filename, isFolder });
        }
        if (isFolder) {
          results.push(...(await this.walkSearch(v.filename, keyword, depth + 1)));
        }
      }
    } catch {
      // ignore unreadable dirs
    }

    return results;
  }

  private async stat(path: string): Promise<{ type: string; size?: number } | null> {
    if (!this.client) return null;

    try {
      const raw = await this.client.stat(path, { details: false });
      const stat = (raw as ResponseDataDetailed<FileStat>)?.data ?? (raw as FileStat);
      return stat ? { type: stat.type, size: stat.size } : null;
    } catch {
      return null;
    }
  }

  private playUrl(remotePath: string): string {
    const params = new URLSearchParams();
    params.set('url', this.server + remotePath);

    if (this.username && this.password) {
      params.set('authorization', `Basic ${Buffer.from(`${this.username}:${this.password}`).toString('base64')}`);
    } else if (this.username) {
      params.set('authorization', `Basic ${Buffer.from(`${this.username}:`).toString('base64')}`);
    }

    return `${this.streamApi}?${params.toString()}`;
  }

  private getPic(remotePath: string, isFolder: boolean): string {
    if (isFolder) return FOLDER_PIC;

    const ext = extname(remotePath).toLowerCase();
    return IMAGE_EXTENSIONS.includes(ext) ? this.playUrl(remotePath) : '';
  }

  private isVideo(path: string): boolean {
    return VIDEO_EXTENSIONS.includes(extname(path).toLowerCase());
  }

  private withSlash(path: string): string {
    return path.endsWith('/') ? path : `${path}/`;
  }
}

export default T5WebdavAdapter;
