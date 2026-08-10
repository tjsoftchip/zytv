import type { ISiteType } from '@shared/config/film';
import { siteTypes } from '@shared/config/film';
import { isNil, isStrEmpty } from '@shared/modules/validate';

import { bridge } from '@/utils/bridge';

import { DEBUG_PREFIX, SITE_PATH_MAP, SITE_SUFFIX_MAP } from './config';

const utilsReadFileDialog = async (filePath: string): Promise<string> => {
  const result = await bridge.selectFolderRead({
    defaultPath: filePath,
    filters: [
      { name: 'JavaScript Files', extensions: ['js'] },
      { name: 'Py Files', extensions: ['py'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  // Web 模式返回空数组，桌面模式返回目录列表；统一取首项或空字符串
  return Array.isArray(result) ? (result[0] ?? '') : '';
};

const utilsWriteFileDialog = async (filePath: string, content: string): Promise<boolean> => {
  const result = await bridge.saveFileDialog(content, {
    defaultPath: filePath,
  });
  return !!result?.status;
};

const utilsReadFileSilence = async (filePath: string): Promise<string> => {
  const result = await bridge.readFile(filePath);
  return result ?? '';
};

const utilsWriteFileSilence = async (filePath: string, content: string): Promise<boolean> => {
  const result = await bridge.writeFile(filePath, content);
  return !!result;
};

const utilsCommonPath = async (): Promise<string> => {
  return await bridge.getPathSystem('userData');
};

const utilsJoinPath = async (...paths: string[]): Promise<string> => {
  return await bridge.joinPath(...paths);
};

export const openFolder = async (type?: ISiteType): Promise<void> => {
  let path = await getPath(type);

  if (!(await bridge.exist(path))) {
    const commonPath = await utilsCommonPath();
    path = await utilsJoinPath(commonPath, 'file');
  }

  await bridge.openPath(path);
};

export const getPath = async (type?: ISiteType): Promise<string> => {
  const commonPath = await utilsCommonPath();

  if (isNil(type) || !siteTypes.includes(type)) return commonPath;

  const relativePath = SITE_PATH_MAP[type];
  if (isStrEmpty(relativePath)) return commonPath;

  return await utilsJoinPath(commonPath, relativePath);
};

export const readFile = async (type: ISiteType, mode: 'dialog' | 'silence' = 'silence'): Promise<string> => {
  const suffix = SITE_SUFFIX_MAP?.[type] ?? 'txt';
  const prefixPath = (await getPath(type)) ?? '';
  const path = await utilsJoinPath(prefixPath, `${DEBUG_PREFIX}.${suffix}`);
  return mode === 'dialog' ? await utilsReadFileDialog(path) : await utilsReadFileSilence(path);
};

export const writeFile = async (
  type: ISiteType,
  content: string,
  mode: 'dialog' | 'silence' = 'silence',
): Promise<boolean> => {
  const suffix = SITE_SUFFIX_MAP?.[type] ?? 'txt';
  const prefixPath = (await getPath(type)) ?? '';
  const path = await utilsJoinPath(prefixPath, `${DEBUG_PREFIX}.${suffix}`);
  return mode === 'dialog' ? await utilsWriteFileDialog(path, content) : await utilsWriteFileSilence(path, content);
};
