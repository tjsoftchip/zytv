import { dirname, extname } from 'node:path';

import { createDir, pathExist, readFile, saveFile } from '@main/utils/file';
import { isNil, isStrEmpty } from '@shared/modules/validate';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';

import type { IScrapeResult } from './scrape';

const PARSER = new XMLParser({ trimValues: true, ignoreAttributes: false });
const BUILDER = new XMLBuilder({ format: true, indentBy: '  ' });

/** 视频路径 → 同目录同名 .nfo（Kodi 约定） */
export const nfoPathOf = (videoPath: string): string => {
  const ext = extname(videoPath);
  return ext ? `${videoPath.slice(0, -ext.length)}.nfo` : `${videoPath}.nfo`;
};

/** 判断视频同目录是否已有 .nfo 缓存 */
export const nfoExists = async (videoPath: string): Promise<boolean> => pathExist(nfoPathOf(videoPath));

interface INfoNode {
  title?: string;
  year?: string | number;
  outline?: string;
  plot?: string;
  thumb?: string;
  rating?: string | number;
  director?: string;
  actor?: string | Array<unknown>;
  genre?: string;
}

const pick = (v: unknown): string => {
  if (isNil(v)) return '';
  if (Array.isArray(v)) return String(v[0] ?? '');
  return String(v);
};

/** 读取同目录 .nfo，解析为刮削结果；无文件或解析失败返回 null */
export const readNfo = async (videoPath: string): Promise<IScrapeResult | null> => {
  const nfoPath = nfoPathOf(videoPath);
  const xml = await readFile(nfoPath, 'utf8');
  if (isNil(xml)) return null;

  try {
    const obj = PARSER.parse(xml);
    const node: INfoNode = obj?.movie ?? obj?.tvshow ?? obj ?? {};
    const name = pick(node.title);
    if (isStrEmpty(name)) return null;

    const yearRaw = pick(node.year);
    const year = yearRaw && !Number.isNaN(Number(yearRaw)) ? Number(yearRaw) : undefined;

    return {
      name,
      year,
      type: pick(node.genre),
      poster: pick(node.thumb),
      blurb: pick(node.outline),
      score: pick(node.rating),
      director: pick(node.director),
      actor: pick(node.actor),
      content: pick(node.plot),
      isScraped: true,
    };
  } catch {
    return null;
  }
};

/** 把刮削结果写入视频同目录 .nfo（Kodi movie 格式） */
export const writeNfo = async (videoPath: string, data: IScrapeResult): Promise<boolean> => {
  const nfoPath = nfoPathOf(videoPath);

  const node: Record<string, string | number> = {
    title: data.name,
  };
  if (!isNil(data.year) && !Number.isNaN(Number(data.year))) node.year = data.year;
  // isStrEmpty 不窄化 string | undefined，此处已判非空，用断言
  if (!isStrEmpty(data.type)) node.genre = data.type!;
  if (!isStrEmpty(data.poster)) node.thumb = data.poster!;
  if (!isStrEmpty(data.blurb)) node.outline = data.blurb!;
  if (!isStrEmpty(data.score)) node.rating = data.score!;
  if (!isStrEmpty(data.director)) node.director = data.director!;
  if (!isStrEmpty(data.actor)) node.actor = data.actor!;
  if (!isStrEmpty(data.content)) node.plot = data.content!;

  try {
    const xml = BUILDER.build({ movie: node });
    await createDir(dirname(nfoPath));
    return await saveFile(nfoPath, xml, 'utf8');
  } catch {
    return false;
  }
};
