import { join } from 'node:path';

import { createClient } from '@libsql/client';
import { loggerService } from '@logger';
import type { IStoreKey } from '@main/services/ConfigManager';
import { configManager, STORE_KEYS } from '@main/services/ConfigManager';
import { ICloudStorage, WebdavStorage } from '@main/services/StorageService';
import { fileDelete, pathExist, readFile, saveFile } from '@main/utils/file';
import { APP_DATABASE_PATH } from '@main/utils/path';
import { LOG_MODULE } from '@shared/config/logger';
import type { ISetting, ISettingKey } from '@shared/config/tblSetting';
import { settingList } from '@shared/config/tblSetting';
import { isArrayEmpty, isObjectEmpty } from '@shared/modules/validate';
import type { IClient, IConfig, IMigrations, IModels, IOrm, ITableName } from '@shared/types/db';
import { randomUUID } from '@zy/crypto';
import type { FSWatcher } from 'chokidar';
import chokidar from 'chokidar';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import JSON5 from 'json5';
import semver from 'semver';

import operater from './crud';
import { mergeHistoryLists } from './historySync';
import { initMigrate, latestVersion, updateMigrate } from './migrations';
import { schemas, tableNames } from './schemas';

const logger = loggerService.withContext(LOG_MODULE.DATABASE);

export class DbService {
  private static instance: DbService | null = null;
  private dbURI: string = '';
  /** 设备 id 持久化文件路径（userData/database/sync-device-id，不参与云同步） */
  private deviceIdPath: string = '';
  private client: IClient | null = null;
  private orm: IOrm | null = null;
  private watcher: FSWatcher | null = null;
  /** 播放落库 debounce 推送定时器（scheduleHistorySyncPush 使用） */
  private pushTimer: NodeJS.Timeout | null = null;
  private subscribers: Map<string, Array<(newValue: any) => void>> = new Map();

  private constructor() {
    this.dbURI = `file:${join(APP_DATABASE_PATH, 'data.db')}`;
    this.deviceIdPath = join(APP_DATABASE_PATH, 'sync-device-id');
  }

  public static getInstance(): DbService {
    if (!DbService.instance) {
      DbService.instance = new DbService();
    }
    return DbService.instance;
  }

  public static reload(): DbService {
    if (DbService.instance) {
      DbService.instance.close();
    }
    DbService.instance = new DbService();
    return DbService.instance;
  }

  /**
   * Connect to database
   */
  private conn(): void {
    const DB_CONFIG: IConfig = {
      url: this.dbURI,
    };

    if (!this.client) this.client = createClient(DB_CONFIG);
    if (!this.orm) this.orm = drizzle({ client: this.client, schema: schemas });
  }

  public async cloudBackup(
    type: ISetting['cloud']['type'],
    options: Omit<ISetting['cloud'], 'type' | 'sync'>,
  ): Promise<boolean> {
    try {
      const { url, username, password } = options || {};
      const content = await this.db.all();

      if (type === 'webdav') {
        const webdav = new WebdavStorage();
        await webdav.initClient({ url, username, password });
        await webdav.putFileContents('config.json', JSON.stringify(content));
      } else if (type === 'icloud') {
        const icloud = new ICloudStorage();
        await icloud.putFileContents('config.json', JSON.stringify(content));
      }
      return true;
    } catch {
      return false;
    }
  }

  public async cloudResume(
    type: ISetting['cloud']['type'],
    options: Omit<ISetting['cloud'], 'type' | 'sync'>,
  ): Promise<boolean> {
    try {
      const { url, username, password } = options || {};

      if (type === 'webdav') {
        const webdav = new WebdavStorage();
        await webdav.initClient({ url, username, password });
        const text = await webdav.getFileContents('config.json');
        const content = JSON5.parse(text as string);
        await this.db.init(content);
      } else if (type === 'icloud') {
        const icloud = new ICloudStorage();
        const text = await icloud.getFileContents('config.json');
        const content = JSON5.parse(text as string);
        await this.db.init(content);
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 本机设备 id（多设备进度同步身份标识）。
   * 存 userData/sync-device-id 文件——不落 tbl_setting：tbl_setting 会经全量
   * cloudBackup/Resume 在设备间覆盖，放那里会互相污染设备身份。
   * 文件损坏时重新生成（旧 id 失效仅影响 deviceId 冲突判定精度，不影响数据）。
   */
  public async getDeviceId(): Promise<string> {
    try {
      if (await pathExist(this.deviceIdPath)) {
        const existing = ((await readFile(this.deviceIdPath)) as string).trim();
        if (existing) return existing;
      }
      const id = randomUUID();
      await saveFile(this.deviceIdPath, id);
      return id;
    } catch (error) {
      logger.warn(`Failed to get device id: ${(error as Error).message}`);
      return randomUUID();
    }
  }

  /** 依据 cloud 设置构造存储客户端（webdav/icloud），未配置类型返回 null */
  private async createSyncStorage(): Promise<WebdavStorage | ICloudStorage | null> {
    const cloudConf = await this.setting.getValue('cloud');
    if (!cloudConf) return null;
    const { type, ...options } = cloudConf;
    if (type === 'webdav') {
      const webdav = new WebdavStorage();
      await webdav.initClient(options);
      return webdav;
    }
    if (type === 'icloud') {
      return new ICloudStorage();
    }
    return null;
  }

  /**
   * 拉取合并（pull）：下载云端 history.json，按业务身份键与本地双向合并，
   * 胜出方写回本地库，合并结果整体回传云端。云端无文件时等价于首次 push。
   */
  public async cloudSyncPull(): Promise<boolean> {
    try {
      const storage = await this.createSyncStorage();
      if (!storage) return false;

      const local = await this.history.all();
      let remote: IModels['history'][] = [];
      try {
        const text = await storage.getFileContents('history.json');
        remote = JSON5.parse(text as string);
        if (!Array.isArray(remote)) remote = [];
      } catch {
        // 云端尚无 history.json：首次同步，全量上传
      }

      const { merged, localUpdates, localRemoveIds } = mergeHistoryLists(local, remote);

      if (localRemoveIds.length) await this.history.remove(localRemoveIds);
      if (localUpdates.length) await this.history.upsertSynced(localUpdates);

      const deviceId = await this.getDeviceId();
      const stamped = merged.map((doc) => ({ ...doc, deviceId: doc.deviceId || deviceId }));
      await storage.putFileContents('history.json', JSON.stringify(stamped));
      logger.info(
        `History sync pull done: merged=${merged.length} updated=${localUpdates.length} removed=${localRemoveIds.length}`,
      );
      return true;
    } catch (error) {
      logger.error(`History sync pull failed: ${(error as Error).message}`);
      return false;
    }
  }

  /**
   * 推送合并（push）：先拉取合并一次（保证不覆盖他端新进度），再把合并结果上传。
   * 与 pull 的区别仅在调用语义（播放落库后的 debounce 触发点）；实现同为双向合并。
   */
  public async cloudSyncPush(): Promise<boolean> {
    return this.cloudSyncPull();
  }

  /** 播放落库后的延迟推送调度：30s debounce，期间反复落库只触发一次上传 */
  public scheduleHistorySyncPush(): void {
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      void this.syncPushIfEnabled();
    }, 30_000);
  }

  /** cloud.sync 开关开启时执行一次 push（落库 debounce 触发；手动路由走 cloudSyncPush 不受开关限制） */
  private async syncPushIfEnabled(): Promise<boolean> {
    try {
      const cloudConf = await this.setting.getValue('cloud');
      if (!cloudConf?.sync) return false;
      const ok = await this.cloudSyncPush();
      if (ok) await this.touchSyncState();
      return ok;
    } catch (error) {
      logger.warn(`History sync push failed: ${(error as Error).message}`);
      return false;
    }
  }

  /** cloud.sync 开关开启时执行一次 pull（应用启动后调用） */
  public async syncPullIfEnabled(): Promise<boolean> {
    try {
      const cloudConf = await this.setting.getValue('cloud');
      if (!cloudConf?.sync) return false;
      const ok = await this.cloudSyncPull();
      if (ok) await this.touchSyncState();
      return ok;
    } catch (error) {
      logger.warn(`History sync pull failed: ${(error as Error).message}`);
      return false;
    }
  }

  /** 同步状态文件路径（userData/database/sync-state.json，本地记录不参与同步） */
  private get syncStatePath(): string {
    return join(APP_DATABASE_PATH, 'sync-state.json');
  }

  /** 成功同步后落盘记录时间（供设置页展示"上次同步时间"） */
  private async touchSyncState(): Promise<void> {
    try {
      await saveFile(this.syncStatePath, JSON.stringify({ lastSyncAt: Date.now() }));
    } catch (error) {
      logger.warn(`Failed to write sync state: ${(error as Error).message}`);
    }
  }

  /** 同步状态查询（设置页展示用） */
  public async getSyncStatus(): Promise<{ lastSyncAt: number; deviceCount: number }> {
    let lastSyncAt = 0;
    try {
      if (await pathExist(this.syncStatePath)) {
        const state = JSON5.parse((await readFile(this.syncStatePath)) as string);
        lastSyncAt = typeof state?.lastSyncAt === 'number' ? state.lastSyncAt : 0;
      }
    } catch {
      lastSyncAt = 0;
    }

    let deviceCount = 0;
    try {
      const rows = await this.history.all();
      deviceCount = new Set(rows.map((r) => r.deviceId).filter(Boolean)).size;
    } catch {
      deviceCount = 0;
    }
    return { lastSyncAt, deviceCount };
  }

  private startWatcher(): void {
    const path = this.dbURI.replace('file:', '');

    this.watcher = chokidar.watch(path, {
      awaitWriteFinish: {
        stabilityThreshold: 500,
      },
    });

    this.watcher.on('change', async () => {
      try {
        const cloudConf = await this.setting.getValue('cloud');
        const { sync = false, type, ...options } = cloudConf || {};

        if (sync) {
          await this.cloudBackup(type, options);
        }
      } catch (error) {
        logger.error('Failed to cloud sync:', error as Error);
      }

      try {
        this.dbSyncStore();
      } catch (error) {
        logger.error('Failed to local sync:', error as Error);
      }
    });
  }

  private async stopWatcher(): Promise<void> {
    if (this.watcher) {
      await this.watcher.close();
    }
    this.watcher = null;
  }

  /**
   * Close database connection
   */
  public async close() {
    if (this.pushTimer) {
      clearTimeout(this.pushTimer);
      this.pushTimer = null;
    }
    if (this.client) {
      this.client.close();
      this.client = null;
      this.orm = null;
    }
    if (this.watcher) {
      await this.stopWatcher();
    }
  }

  /**
   * Get current database version
   * @returns string
   */
  private async getDbVersion(): Promise<string> {
    if (!this.client || !this.orm) {
      return '0.0.0';
    }

    try {
      const dbRes = (await this.setting.getValue('version')) || '0.0.0';
      const version = semver.valid(dbRes) || '0.0.0';
      return version;
    } catch {
      return '0.0.0';
    }
  }

  /**
   * Migrate database to the latest version
   */
  public async migrate(): Promise<void> {
    if (!this.client || !this.orm) {
      return;
    }

    const dbVersion = await this.getDbVersion();
    logger.info(`Current version: ${dbVersion}`);

    if (semver.gte(dbVersion, latestVersion)) return;

    const migrationList: IMigrations =
      dbVersion === '0.0.0' ? [initMigrate] : updateMigrate.filter((m) => semver.gt(m.version, dbVersion));

    for (const { version, migrate } of migrationList) {
      try {
        await migrate(this.orm, schemas);
        await this.orm
          .update(schemas.setting)
          .set({ value: { data: dbVersion === '0.0.0' ? latestVersion : version } })
          .where(eq(schemas.setting.key, 'version'));

        logger.info(`Migrate to ${version} success`);
      } catch (error) {
        if (dbVersion === '0.0.0') {
          await fileDelete(this.dbURI);
        }
        throw new Error(`Migrate to ${version} failed: ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  /**
   * Sync database to config manager
   */
  private async dbSyncStore(): Promise<void> {
    const config = await this.setting.all();

    STORE_KEYS.forEach((key) => {
      if (config[key] !== undefined) {
        configManager.set(key as IStoreKey, config[key] as any);
      }
    });
  }

  /**
   * 补齐 tbl_setting 缺失的默认键（新版本新增键如 cec/dlnaReceiver，旧库升级后没有该行）。
   * 原因：/v1/setting 响应 schema 用 Type.Record(Union(settingKeys)) 编译出全键 required 校验，
   * 旧库缺键时 Fastify 响应校验报 "<key> is required"。
   */
  private async ensureSettingDefaults(): Promise<void> {
    if (!this.orm) return;
    try {
      const existing = await this.setting.all();
      const missing = settingList.filter((item) => item.key !== 'version' && existing[item.key] === undefined);
      for (const item of missing) {
        await this.setting.add({ key: item.key as ISettingKey, value: item.value });
        logger.info(`Setting default ensured: ${item.key}`);
      }
    } catch (error) {
      logger.warn(`Failed to ensure setting defaults: ${(error as Error).message}`);
    }
  }

  /**
   * Initialize the database connection and create tables
   */
  public async init(): Promise<void> {
    try {
      this.conn();
      await this.migrate();
      await this.ensureSettingDefaults();
      await this.dbSyncStore();
      this.startWatcher();

      logger.info('Initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize database:', error as Error);
      throw new Error(`Database initialization failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /** 事件订阅（原 subscribe，为 tbl_subscribe 的 CRUD getter 让位而更名） */
  public watch<T>(key: string, callback: (newValue: T) => void) {
    if (!this.subscribers.has(key)) {
      this.subscribers.set(key, []);
    }
    this.subscribers.get(key)!.push(callback);
  }

  public unwatch<T>(key: string, callback: (newValue: T) => void) {
    const subscribers = this.subscribers.get(key);
    if (subscribers) {
      this.subscribers.set(
        key,
        subscribers.filter((subscriber) => subscriber !== callback),
      );
    }
  }

  private notifySubscribers<T>(key: string, newValue: T) {
    const subscribers = this.subscribers.get(key);
    if (subscribers) {
      subscribers.forEach((subscriber) => subscriber(newValue));
    }
  }

  public get tableNames() {
    return tableNames;
  }

  public get db() {
    const TABLE_OPERATIONS = {
      analyze: this.analyze,
      channel: this.channel,
      history: this.history,
      iptv: this.iptv,
      plugin: this.plugin,
      setting: this.setting,
      site: this.site,
      star: this.star,
    };

    return {
      all: async (tableNames: ITableName[] = []): Promise<Partial<Record<ITableName, any>>> => {
        if (isArrayEmpty(tableNames) || isArrayEmpty(tableNames.filter(Boolean))) {
          tableNames = Object.keys(TABLE_OPERATIONS) as ITableName[];
        }

        const results = await Promise.all(tableNames.map((name) => TABLE_OPERATIONS[name].all()));

        return Object.fromEntries(tableNames.map((name, i) => [name, results[i]]));
      },

      init: async (doc: Partial<Record<ITableName, any>>): Promise<Partial<Record<ITableName, any>>> => {
        const tableNames = Object.keys(doc).filter((name) =>
          name in TABLE_OPERATIONS && name === 'setting' ? !isObjectEmpty(doc[name]) : !isArrayEmpty(doc[name]),
        ) as ITableName[];
        const results = await Promise.all(tableNames.map((name) => TABLE_OPERATIONS[name].set(doc[name])));
        return Object.fromEntries(tableNames.map((name, i) => [name, results[i]]));
      },

      clear: async (tableNames: ITableName[] = []): Promise<Partial<Record<ITableName, any>>> => {
        if (isArrayEmpty(tableNames)) {
          tableNames = Object.keys(TABLE_OPERATIONS) as ITableName[];
        }

        const results = await Promise.all(tableNames.map((name) => TABLE_OPERATIONS[name].clear()));

        return Object.fromEntries(tableNames.map((name, i) => [name, results[i]]));
      },
    };
  }

  public get analyze() {
    return {
      all: () => operater.analyze.all(this.orm!, schemas),
      active: () => operater.analyze.active(this.orm!, schemas),
      get: (id: string) => operater.analyze.get(this.orm!, schemas, id),
      getByField: (doc: Partial<{ [K in keyof IModels['analyze']]: any } & { page: number; pageSize: number }>) =>
        operater.analyze.getByField(this.orm!, schemas, doc),
      add: (doc: IModels['analyze']) => operater.analyze.add(this.orm!, schemas, doc),
      update: (ids: string[], doc: IModels['analyze']) => operater.analyze.update(this.orm!, schemas, ids, doc),
      remove: (ids: string[]) => operater.analyze.remove(this.orm!, schemas, ids),
      removeByField: (doc: Partial<{ [K in keyof IModels['analyze']]: any }>) =>
        operater.analyze.removeByField(this.orm!, schemas, doc),
      set: (doc: Array<IModels['analyze']>) => operater.analyze.set(this.orm!, schemas, doc),
      clear: () => operater.analyze.clear(this.orm!, schemas),
      page: (page: number = 1, pageSize: number = 20, kw?: string) =>
        operater.analyze.page(this.orm!, schemas, page, pageSize, kw),
    };
  }

  public get channel() {
    return {
      all: () => operater.channel.all(this.orm!, schemas),
      get: (id: string) => operater.channel.get(this.orm!, schemas, id),
      getByField: (doc: Partial<{ [K in keyof IModels['channel']]: any } & { page: number; pageSize: number }>) =>
        operater.channel.getByField(this.orm!, schemas, doc),
      add: (doc: IModels['channel']) => operater.channel.add(this.orm!, schemas, doc),
      update: (ids: string[], doc: IModels['channel']) => operater.channel.update(this.orm!, schemas, ids, doc),
      remove: (ids: string[]) => operater.channel.remove(this.orm!, schemas, ids),
      removeByField: (doc: Partial<{ [K in keyof IModels['channel']]: any }>) =>
        operater.channel.removeByField(this.orm!, schemas, doc),
      set: (doc: Array<IModels['channel']>) => operater.channel.set(this.orm!, schemas, doc),
      clear: () => operater.channel.clear(this.orm!, schemas),
      page: (page: number = 1, pageSize: number = 20, kw: string = '', group: string = '') =>
        operater.channel.page(this.orm!, schemas, page, pageSize, kw, group),
      group: () => operater.channel.group(this.orm!, schemas),
    };
  }

  public get history() {
    return {
      all: () => operater.history.all(this.orm!, schemas),
      get: (id: string) => operater.history.get(this.orm!, schemas, id),
      getByField: (doc: Partial<{ [K in keyof IModels['history']]: any } & { page: number; pageSize: number }>) =>
        operater.history.getByField(this.orm!, schemas, doc),
      add: (doc: IModels['history']) => operater.history.add(this.orm!, schemas, doc),
      update: (ids: string[], doc: IModels['history']) => operater.history.update(this.orm!, schemas, ids, doc),
      remove: (ids: string[]) => operater.history.remove(this.orm!, schemas, ids),
      removeByField: (doc: Partial<{ [K in keyof IModels['history']]: any }>) =>
        operater.history.removeByField(this.orm!, schemas, doc),
      set: (doc: Array<IModels['history']>) => operater.history.set(this.orm!, schemas, doc),
      clear: () => operater.history.clear(this.orm!, schemas),
      page: (page: number = 1, pageSize: number = 20, kw?: string, type?: IModels['history']['type'][]) =>
        operater.history.page(this.orm!, schemas, page, pageSize, kw, type),
      sinceVersion: (version: number) => operater.history.sinceVersion(this.orm!, schemas, version),
      maxSyncVersion: () => operater.history.maxSyncVersion(this.orm!, schemas),
      upsertSynced: (docs: Array<IModels['history']>) => operater.history.upsertSynced(this.orm!, schemas, docs),
    };
  }

  public get ktvScores() {
    return {
      all: () => operater.ktvScore.all(this.orm!, schemas),
      add: (doc: IModels['ktvScores']) => operater.ktvScore.add(this.orm!, schemas, doc),
      bySong: (songHash: string, singer?: string) => operater.ktvScore.bySong(this.orm!, schemas, songHash, singer),
      rank: (since: number = 0, kw?: string, limit: number = 50) =>
        operater.ktvScore.rank(this.orm!, schemas, since, kw, limit),
      bestOfSong: (songHash: string) => operater.ktvScore.bestOfSong(this.orm!, schemas, songHash),
    };
  }

  public get iptv() {
    return {
      all: () => operater.iptv.all(this.orm!, schemas),
      active: () => operater.iptv.active(this.orm!, schemas),
      get: (id: string) => operater.iptv.get(this.orm!, schemas, id),
      getByField: (doc: Partial<{ [K in keyof IModels['iptv']]: any } & { page: number; pageSize: number }>) =>
        operater.iptv.getByField(this.orm!, schemas, doc),
      add: (doc: IModels['iptv']) => operater.iptv.add(this.orm!, schemas, doc),
      update: (ids: string[], doc: IModels['iptv']) => operater.iptv.update(this.orm!, schemas, ids, doc),
      remove: (ids: string[]) => operater.iptv.remove(this.orm!, schemas, ids),
      removeByField: (doc: Partial<{ [K in keyof IModels['iptv']]: any }>) =>
        operater.iptv.removeByField(this.orm!, schemas, doc),
      set: (doc: Array<IModels['iptv']>) => operater.iptv.set(this.orm!, schemas, doc),
      clear: () => operater.iptv.clear(this.orm!, schemas),
      page: (page: number = 1, pageSize: number = 20, kw?: string) =>
        operater.iptv.page(this.orm!, schemas, page, pageSize, kw),
    };
  }

  public get plugin() {
    return {
      all: () => operater.plugin.all(this.orm!, schemas),
      get: (id: string) => operater.plugin.get(this.orm!, schemas, id),
      getByField: (doc: Partial<{ [K in keyof IModels['plugin']]: any } & { page: number; pageSize: number }>) =>
        operater.plugin.getByField(this.orm!, schemas, doc),
      add: (doc: IModels['plugin']) => operater.plugin.add(this.orm!, schemas, doc),
      update: (ids: string[], doc: IModels['plugin']) => operater.plugin.update(this.orm!, schemas, ids, doc),
      remove: (ids: string[]) => operater.plugin.remove(this.orm!, schemas, ids),
      removeByField: (doc: Partial<{ [K in keyof IModels['plugin']]: any }>) =>
        operater.plugin.removeByField(this.orm!, schemas, doc),
      set: (doc: Array<IModels['plugin']>) => operater.plugin.set(this.orm!, schemas, doc),
      clear: () => operater.plugin.clear(this.orm!, schemas),
      page: (page: number = 1, pageSize: number = 20, kw?: string) =>
        operater.plugin.page(this.orm!, schemas, page, pageSize, kw),
    };
  }

  public get media() {
    return {
      all: () => operater.media.all(this.orm!, schemas),
      get: (id: string) => operater.media.get(this.orm!, schemas, id),
      getByField: (doc: Partial<{ [K in keyof IModels['media']]: any } & { page: number; pageSize: number }>) =>
        operater.media.getByField(this.orm!, schemas, doc),
      add: (doc: IModels['media']) => operater.media.add(this.orm!, schemas, doc),
      update: (ids: string[], doc: IModels['media']) => operater.media.update(this.orm!, schemas, ids, doc),
      remove: (ids: string[]) => operater.media.remove(this.orm!, schemas, ids),
      removeByField: (doc: Partial<{ [K in keyof IModels['media']]: any }>) =>
        operater.media.removeByField(this.orm!, schemas, doc),
      set: (doc: Array<IModels['media']>) => operater.media.set(this.orm!, schemas, doc),
      clear: () => operater.media.clear(this.orm!, schemas),
      page: (page: number = 1, pageSize: number = 20, kw?: string, kind?: string, siteId?: string) =>
        operater.media.page(this.orm!, schemas, page, pageSize, kw, kind, siteId),
      episodesOf: (parentId: string) => operater.media.episodesOf(this.orm!, schemas, parentId),
      getTopLevelByIds: (ids: string[]) => operater.media.getTopLevelByIds(this.orm!, schemas, ids),
    };
  }

  public get ktv() {
    return {
      all: () => operater.ktv.all(this.orm!, schemas),
      get: (id: string) => operater.ktv.get(this.orm!, schemas, id),
      getByPath: (path: string) => operater.ktv.getByPath(this.orm!, schemas, path),
      upsertByPath: (doc: Omit<IModels['ktvSongs'], 'createdAt' | 'updatedAt'>) =>
        operater.ktv.upsertByPath(this.orm!, schemas, doc),
      add: (doc: IModels['ktvSongs']) => operater.ktv.add(this.orm!, schemas, doc),
      update: (ids: string[], doc: Partial<IModels['ktvSongs']>) => operater.ktv.update(this.orm!, schemas, ids, doc),
      remove: (ids: string[]) => operater.ktv.remove(this.orm!, schemas, ids),
      removeStale: (dir: string, keepPaths: string[]) => operater.ktv.removeStale(this.orm!, schemas, dir, keepPaths),
      clear: () => operater.ktv.clear(this.orm!, schemas),
      page: (page: number = 1, pageSize: number = 20, kw?: string, analyzed?: boolean) =>
        operater.ktv.page(this.orm!, schemas, page, pageSize, kw, analyzed),
    };
  }

  public get setting() {
    return {
      all: () => operater.setting.all(this.orm!, schemas),
      get: (key: ISettingKey) => operater.setting.get(this.orm!, schemas, key),
      getValue: async (key: ISettingKey) => {
        const result = await operater.setting.get(this.orm!, schemas, key);
        const raw = result?.value?.data;
        if (typeof raw === 'string') {
          try {
            return JSON.parse(raw);
          } catch {
            return raw;
          }
        }
        return raw ?? '';
      },
      add: async (doc: { key: ISettingKey; value: any }) => {
        const result = await operater.setting.add(this.orm!, schemas, doc);
        this.notifySubscribers(`setting:${doc.key}`, doc.value);
        return result;
      },
      update: async (doc: { key: ISettingKey; value: any }) => {
        const result = await operater.setting.update(this.orm!, schemas, doc);
        this.notifySubscribers(`setting:${doc.key}`, doc.value);
        return result;
      },
      remove: async (keys: ISettingKey[]) => {
        const result = await operater.setting.remove(this.orm!, schemas, keys);
        keys.forEach((key) => {
          this.notifySubscribers(`setting:${key}`, null);
        });
        return result;
      },
      set: async (doc: Array<{ key: ISettingKey; value: any }>) => {
        const result = await operater.setting.set(this.orm!, schemas, doc);
        Object.entries(doc).forEach(([key, value]) => {
          this.notifySubscribers(`setting:${key}`, value);
        });
        return result;
      },
      clear: async () => {
        const result = await operater.setting.clear(this.orm!, schemas);
        this.notifySubscribers('setting:*', null);
        return result;
      },
    };
  }

  public get site() {
    return {
      all: () => operater.site.all(this.orm!, schemas),
      active: () => operater.site.active(this.orm!, schemas),
      get: (id: string) => operater.site.get(this.orm!, schemas, id),
      getByField: (doc: Partial<{ [K in keyof IModels['site']]: any } & { page: number; pageSize: number }>) =>
        operater.site.getByField(this.orm!, schemas, doc),
      add: (doc: IModels['site']) => operater.site.add(this.orm!, schemas, doc),
      update: (ids: string[], doc: IModels['site']) => operater.site.update(this.orm!, schemas, ids, doc),
      remove: (ids: string[]) => operater.site.remove(this.orm!, schemas, ids),
      removeByField: (doc: Partial<{ [K in keyof IModels['site']]: any }>) =>
        operater.site.removeByField(this.orm!, schemas, doc),
      set: (doc: Array<IModels['site']>) => operater.site.set(this.orm!, schemas, doc),
      clear: () => operater.site.clear(this.orm!, schemas),
      page: (page: number = 1, pageSize: number = 20, kw?: string) =>
        operater.site.page(this.orm!, schemas, page, pageSize, kw),
      group: () => operater.site.group(this.orm!, schemas),
    };
  }

  public get star() {
    return {
      all: () => operater.star.all(this.orm!, schemas),
      get: (id: string) => operater.star.get(this.orm!, schemas, id),
      getByField: (doc: Partial<{ [K in keyof IModels['star']]: any } & { page: number; pageSize: number }>) =>
        operater.star.getByField(this.orm!, schemas, doc),
      add: (doc: IModels['star']) => operater.star.add(this.orm!, schemas, doc),
      update: (ids: string[], doc: IModels['star']) => operater.star.update(this.orm!, schemas, ids, doc),
      remove: (ids: string[]) => operater.star.remove(this.orm!, schemas, ids),
      removeByField: (doc: Partial<{ [K in keyof IModels['star']]: any }>) =>
        operater.star.removeByField(this.orm!, schemas, doc),
      set: (doc: Array<IModels['star']>) => operater.star.set(this.orm!, schemas, doc),
      clear: () => operater.star.clear(this.orm!, schemas),
      page: (page: number = 1, pageSize: number = 20, kw?: string, type?: IModels['star']['type'][]) =>
        operater.star.page(this.orm!, schemas, page, pageSize, kw, type),
    };
  }

  public get subscribe() {
    return {
      all: () => operater.subscribe.all(this.orm!, schemas),
      get: (id: string) => operater.subscribe.get(this.orm!, schemas, id),
      getByField: (doc: Partial<{ [K in keyof IModels['subscribe']]: any } & { page: number; pageSize: number }>) =>
        operater.subscribe.getByField(this.orm!, schemas, doc),
      add: (doc: IModels['subscribe']) => operater.subscribe.add(this.orm!, schemas, doc),
      addUnique: (doc: Partial<IModels['subscribe']>) => operater.subscribe.addUnique(this.orm!, schemas, doc),
      update: (ids: string[], doc: Partial<IModels['subscribe']>) =>
        operater.subscribe.update(this.orm!, schemas, ids, doc),
      remove: (ids: string[]) => operater.subscribe.remove(this.orm!, schemas, ids),
      removeByVideo: (siteSource: string, videoId: string) =>
        operater.subscribe.removeByVideo(this.orm!, schemas, siteSource, videoId),
      clear: () => operater.subscribe.clear(this.orm!, schemas),
      page: (page: number = 1, pageSize: number = 20, kw?: string) =>
        operater.subscribe.page(this.orm!, schemas, page, pageSize, kw),
    };
  }
}

export const dbService = DbService.getInstance();
