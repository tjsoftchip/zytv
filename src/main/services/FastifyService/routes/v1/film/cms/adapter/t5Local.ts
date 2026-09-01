import { basename, extname, isAbsolute, join, resolve } from 'node:path';

import { loggerService } from '@logger';
import { PREFIX_API } from '@shared/config/env';
import { LOG_MODULE } from '@shared/config/logger';
import { isJsonStr } from '@shared/modules/validate';
import type { ICmsCategory, ICmsParams, ICmsResultPromise, IConstructorOptions } from '@shared/types/cms';
import JSON5 from 'json5';

interface IExtConfig {
  /** 本地目录根列表 */
  roots?: string[];
  /** 是否显示隐藏文件/目录 */
  showHidden?: boolean;
  /** 是否显示非视频文件（仅当为 false 时过滤为视频文件） */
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

class T5LocalAdapter {
  private roots: string[] = [];
  private showHidden: boolean = false;
  private showAll: boolean = false;
  private streamApi: string = `${PREFIX_API}/v1/file/stream`;

  constructor(source: IConstructorOptions) {
    const ext = source.ext ?? '';
    if (isJsonStr(ext)) {
      const config = JSON5.parse(ext) as IExtConfig;
      this.roots = Array.isArray(config.roots) ? config.roots.filter((root) => isAbsolute(root)) : [];
      this.showHidden = config.showHidden ?? false;
      this.showAll = config.showAll ?? false;
    }
  }

  async init(): ICmsResultPromise['init'] {}

  async home(): ICmsResultPromise['home'] {
    const classes = this.roots.map((root) => ({
      type_id: root,
      type_name: basename(root) || root,
    }));

    return { class: classes, filters: {} };
  }

  async homeVod(): ICmsResultPromise['homeVod'] {
    return { page: 1, pagecount: 0, total: 0, list: [] };
  }

  async category(doc: ICmsParams['category']): ICmsResultPromise['category'] {
    const { tid = '', page = 1 } = doc || {};

    const dirPath = tid || this.roots[0] || '';
    const items = await this.readDir(dirPath);

    return this.toList(items, dirPath, page);
  }

  async detail(doc: ICmsParams['detail']): ICmsResultPromise['detail'] {
    const { ids } = doc || {};
    const filePath = ids || '';

    const stat = await this.stat(filePath);
    if (!stat) return { page: 1, pagecount: 0, total: 0, list: [] };

    const isFolder = stat.isDirectory();
    const vodId = isFolder ? this.withSlash(filePath) : filePath;

    return {
      page: 1,
      pagecount: 1,
      total: 1,
      list: [
        {
          vod_id: vodId,
          vod_name: basename(filePath) || filePath,
          vod_pic: this.getPic(filePath, isFolder),
          vod_remarks: isFolder ? '' : toSize(stat.size),
          vod_blurb: filePath,
          vod_play_from: '本地文件',
          vod_play_url: `${basename(filePath)}$${this.streamUrl(filePath)}`,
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
    for (const root of this.roots) {
      await this.searchDir(root, keyword, results, 0);
    }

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
      const name = basename(item.path) || item.path;
      const vodId = item.isFolder ? this.withSlash(item.path) : item.path;

      return {
        vod_id: vodId,
        vod_name: name,
        vod_pic: this.getPic(item.path, item.isFolder),
        vod_remarks: item.isFolder ? '' : this.getExtName(item.path),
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
    if (!isAbsolute(dirPath)) return [];

    try {
      const entries = await import('node:fs/promises').then((fs) => fs.readdir(dirPath, { withFileTypes: true }));
      const items: Array<{ path: string; isFolder: boolean }> = [];

      for (const entry of entries) {
        if (!this.showHidden && entry.name.startsWith('.')) continue;

        const fullPath = join(dirPath, entry.name);
        const isFolder = entry.isDirectory();

        if (isFolder) {
          items.push({ path: fullPath, isFolder: true });
        } else if (this.showAll || this.isVideo(fullPath)) {
          items.push({ path: fullPath, isFolder: false });
        }
      }

      return items;
    } catch (error) {
      logger.warn(`Read directory failed: ${dirPath}`, error as Error);
      return [];
    }
  }

  private async searchDir(
    dirPath: string,
    keyword: string,
    results: Array<{ path: string; isFolder: boolean }>,
    depth: number,
  ): Promise<void> {
    if (depth > 5) return;

    try {
      const entries = await import('node:fs/promises').then((fs) => fs.readdir(dirPath, { withFileTypes: true }));

      for (const entry of entries) {
        if (!this.showHidden && entry.name.startsWith('.')) continue;

        const fullPath = join(dirPath, entry.name);
        const isFolder = entry.isDirectory();
        const lowerName = entry.name.toLowerCase();

        const matched = isFolder
          ? lowerName.includes(keyword)
          : (this.showAll || this.isVideo(fullPath)) && lowerName.includes(keyword);

        if (matched) results.push({ path: fullPath, isFolder });
        if (isFolder) await this.searchDir(fullPath, keyword, results, depth + 1);
      }
    } catch {
      // ignore unreadable dirs
    }
  }

  private stat(path: string): Promise<{ size: number; isDirectory: () => boolean } | null> {
    if (!isAbsolute(path)) return Promise.resolve(null);

    return import('node:fs/promises')
      .then((fs) => fs.stat(path))
      .then(
        (stat) => stat,
        () => null,
      );
  }

  private streamUrl(filePath: string): string {
    return `${this.streamApi}?path=${encodeURIComponent(resolve(filePath))}`;
  }

  private getPic(filePath: string, isFolder: boolean): string {
    if (isFolder) return FOLDER_PIC;

    const ext = this.getExtName(filePath);
    return IMAGE_EXTENSIONS.includes(ext) ? this.streamUrl(filePath) : '';
  }

  private getExtName(filePath: string): string {
    return extname(filePath).toLowerCase();
  }

  private isVideo(filePath: string): boolean {
    return VIDEO_EXTENSIONS.includes(this.getExtName(filePath));
  }

  private withSlash(path: string): string {
    return path.endsWith('/') ? path : `${path}/`;
  }
}

export default T5LocalAdapter;
