import { dbService } from '@main/services/DbService';
import { fileStorage } from '@main/services/FileStorage';
import type {
  ClearDataBody,
  ExportDataBody,
  ImportCompleteDataBody,
  ImportSimpleDataBody,
} from '@server/schemas/v1/data/db';
import { clearSchema, exportSchema, importCompleteSchema, importSimpleSchema } from '@server/schemas/v1/data/db';
import type { IDataPutType, IDataSimpleType } from '@shared/config/data';
import { DATA_PAGE, DATA_PUT_TYPE, DATA_SIMPLE_TYPE, DATA_TABLE_PAGE } from '@shared/config/data';
import { isArrayEmpty, isObjectEmpty } from '@shared/modules/validate';
import type { ITableName } from '@shared/types/db';
import type { FastifyPluginAsync } from 'fastify';

import { importMusicSourceText } from '../music/adapter/musicfree';
import { removeCustomSources } from '../music/adapter/store';
import { convertCompleteToStandard, convertSimpleToStandard, getContent } from './utils/data';

const API_PREFIX = 'data/db';

const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.delete<{ Body: ClearDataBody }>(
    `/${API_PREFIX}/clear`,
    {
      schema: clearSchema,
    },
    async (req, reply) => {
      try {
        const { type = [] } = req.body;

        const TABLE_NAMES = dbService.tableNames;
        const tables = type.filter((t) => TABLE_NAMES.includes(t as ITableName));
        if (type.includes(DATA_PAGE.FILM)) tables.push(...DATA_TABLE_PAGE.FILM);
        if (type.includes(DATA_PAGE.LIVE)) tables.push(...DATA_TABLE_PAGE.LIVE);
        if (type.includes(DATA_PAGE.MOMENT)) tables.push(...DATA_TABLE_PAGE.MOMENT);
        if (type.includes(DATA_PAGE.PARSE)) tables.push(...DATA_TABLE_PAGE.PARSE);
        const others = type.filter((t) => !TABLE_NAMES.includes(t as ITableName));

        const otherActions: Record<string, () => Promise<void>> = {
          cache: async () => {
            await fileStorage.clearTempCache();
          },
        };

        if (!isArrayEmpty(tables)) await dbService.db.clear(tables as ITableName[]);
        await Promise.all(others.filter((t) => t in otherActions).map((t) => otherActions[t]()));

        return reply.code(200).send({ code: 0, msg: 'ok', data: { success: true } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  fastify.post<{ Body: ExportDataBody }>(
    `/${API_PREFIX}/export`,
    {
      schema: exportSchema,
    },
    async (req, reply) => {
      try {
        const { type = [] } = req.body;

        const TABLE_NAMES = dbService.tableNames;
        const tables = type.filter((t) => TABLE_NAMES.includes(t as ITableName));
        if (type.includes(DATA_PAGE.FILM)) tables.push(...DATA_TABLE_PAGE.FILM);
        if (type.includes(DATA_PAGE.LIVE)) tables.push(...DATA_TABLE_PAGE.LIVE);
        if (type.includes(DATA_PAGE.MOMENT)) tables.push(...DATA_TABLE_PAGE.MOMENT);
        if (type.includes(DATA_PAGE.PARSE)) tables.push(...DATA_TABLE_PAGE.PARSE);

        const res = await dbService.db.all(tables as ITableName[]);
        return reply.code(200).send({ code: 0, msg: 'ok', data: res });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  fastify.post<{ Body: ImportCompleteDataBody }>(
    `/${API_PREFIX}/import/complete`,
    {
      schema: importCompleteSchema,
    },
    async (req, reply) => {
      try {
        const { api, putType } = req.body as { api: string; putType: IDataPutType };
        const method = putType === DATA_PUT_TYPE.ADDITIONAL ? 'add' : 'set';

        const data = await convertCompleteToStandard(api);
        if (putType === DATA_PUT_TYPE.ADDITIONAL) delete data.setting;
        if (isObjectEmpty(data) || Object.keys(data).every((k) => isArrayEmpty(data[k]))) {
          return reply
            .code(200)
            .send({ code: 0, msg: 'ok', data: { success: false, message: 'No valid data to import' } });
        }

        const ops = (Object.keys(data) as ITableName[]).map((t) => dbService[t][method](data[t] as any));
        const res = await Promise.allSettled(ops);

        const ststus = !res.some((r) => r.status === 'rejected');
        if (!ststus) {
          return reply
            .code(200)
            .send({ code: 0, msg: 'ok', data: { success: false, message: 'Dirty data to import' } });
        }

        return reply.code(200).send({ code: 0, msg: 'ok', data: { success: ststus } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );

  fastify.post<{ Body: ImportSimpleDataBody }>(
    `/${API_PREFIX}/import/simple`,
    {
      schema: importSimpleSchema,
    },
    async (req, reply) => {
      try {
        const { api, putType, remoteType } = req.body as {
          api: string;
          putType: IDataPutType;
          remoteType: IDataSimpleType;
        };
        const method = putType === DATA_PUT_TYPE.ADDITIONAL ? 'add' : 'set';

        // 音乐快捷配置：lxmusic / freemusic —— 不写视频数据表，走音乐源体系
        // （持久化 tbl_setting.musicSources + registry 注册；支持在线 URL 与本地文件）
        if (remoteType === DATA_SIMPLE_TYPE.LX_MUSIC || remoteType === DATA_SIMPLE_TYPE.FREE_MUSIC) {
          try {
            const text = await getContent(api);
            if (!text) {
              return reply
                .code(200)
                .send({ code: 0, msg: 'ok', data: { success: false, message: 'No valid data to import' } });
            }
            // 覆盖 = 清空既有音乐自定义源后重新导入；追加 = 增量导入
            if (putType === DATA_PUT_TYPE.OVERWRITE) await removeCustomSources([]);
            const result = await importMusicSourceText(text, api);
            const message = result.failed.length
              ? `部分源导入失败: ${result.failed.map((f) => f.name).join('、')}`
              : result.registered === 0 && result.skipped > 0
                ? '源均已存在（已跳过）'
                : undefined;
            const success = result.registered > 0 || result.failed.length === 0;
            return reply.code(200).send({ code: 0, msg: 'ok', data: { success, message } });
          } catch (error) {
            fastify.log.error(error);
            return reply
              .code(200)
              .send({ code: 0, msg: 'ok', data: { success: false, message: (error as Error).message } });
          }
        }

        const data = await convertSimpleToStandard(api, remoteType);
        if (putType === DATA_PUT_TYPE.ADDITIONAL) delete data.setting;
        if (isObjectEmpty(data) || Object.keys(data).every((k) => isArrayEmpty(data[k]))) {
          return reply
            .code(200)
            .send({ code: 0, msg: 'ok', data: { success: false, message: 'No valid data to import' } });
        }

        const ops = (Object.keys(data) as ITableName[]).map((t) => dbService[t][method](data[t] as any));
        const res = await Promise.allSettled(ops);

        const ststus = !res.some((r) => r.status === 'rejected');
        if (!ststus) {
          return reply
            .code(200)
            .send({ code: 0, msg: 'ok', data: { success: false, message: 'Dirty data to import' } });
        }

        return reply.code(200).send({ code: 0, msg: 'ok', data: { success: ststus } });
      } catch (error) {
        fastify.log.error(error);
        return reply.code(500).send({ code: -1, msg: (error as Error).message, data: null });
      }
    },
  );
};

export default api;
