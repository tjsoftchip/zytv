import type { Buffer } from 'node:buffer';
import { resolve } from 'node:path';
import { Writable } from 'node:stream';

import fastifyCors from '@fastify/cors';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { loggerService } from '@logger';
import { configManager } from '@main/services/ConfigManager';
import { dlnaReceiverService } from '@main/services/DlnaReceiverService';
import { remoteControlService } from '@main/services/RemoteControlService';
import { Schema } from '@main/types/server';
import { pathExist } from '@main/utils/file';
import { APP_RUNTIME_PATH } from '@main/utils/path';
import { isDev } from '@main/utils/systemInfo';
import { APP_NAME, APP_VERSION } from '@shared/config/appInfo';
import { PORT } from '@shared/config/env';
import { LOG_MODULE } from '@shared/config/logger';
import { CacheService } from '@shared/modules/cache';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fastify from 'fastify';
import JSON5 from 'json5';
import qs from 'qs';

import routeModules from './routes';
import { ResponseErrorSchema, ResponseRedirectSchema, ResponseSuccessSchema } from './schemas/base';

const logger = loggerService.withContext(LOG_MODULE.FASTIFY);

/**
 * 定位 renderer 静态产物目录（out/renderer），按可靠性排序：
 * 1) import.meta.dirname/../renderer —— 与窗口加载路径完全一致（out/main → ../renderer）：
 *    桌面 GUI 能打开页面，这里就一定能托管，打包/asar 场景最可靠；
 * 2) app.getAppPath()/out/renderer —— 打包后为 resources/app.asar（内含 out/renderer），dev 下即项目根；
 * 3) process.cwd()/out/renderer —— 兜底（部分启动方式 cwd 即项目根，如 electron-vite dev）。
 */
const rendererCandidates = (): string[] => [
  resolve(import.meta.dirname, '../renderer'),
  resolve(APP_RUNTIME_PATH, 'out', 'renderer'),
  resolve(process.cwd(), 'out', 'renderer'),
];

async function resolveRendererRoot(): Promise<string> {
  for (const candidate of rendererCandidates()) {
    if (await pathExist(candidate)) return candidate;
  }
  return '';
}

export class FastifyService {
  private static instance: FastifyService | null = null;
  private server: FastifyInstance | null = null;
  private PORT: number = PORT;

  private constructor() {
    // Private constructor to enforce singleton pattern
  }

  public static getInstance(): FastifyService {
    if (!FastifyService.instance) {
      FastifyService.instance = new FastifyService();
    }
    return FastifyService.instance;
  }

  public async start(): Promise<boolean> {
    if (this.server) return true;

    try {
      this.server = fastify({
        ajv: {
          customOptions: {
            allErrors: true,
            coerceTypes: 'array',
            removeAdditional: false,
            // useDefaults: true,
          },
        },
        bodyLimit: 1024 * 1024 * 3,
        connectionTimeout: 65_000,
        disableRequestLogging: true,
        forceCloseConnections: true,
        logger: {
          level: isDev || configManager.debug ? 'debug' : 'info',
          stream: this.createLogStream(),
        },
        requestTimeout: 60_000,
        routerOptions: {
          ignoreTrailingSlash: true,
          maxParamLength: 1024 * 10,
          querystringParser: (str: string) => qs.parse(str),
        },
        trustProxy: true,
      }); // Initialize Fastify server
      this.server.withTypeProvider<TypeBoxTypeProvider>(); // Set TypeBox as the default type provider

      this.registerHandlers(); // Register handlers
      this.registerHooks(); // Register hooks
      this.registerSchemas(); // Register schemas
      await this.registerPlugins(); // Register plugins
      await this.registerRoutes(); // Register routes

      // 手机遥控 WS 通道（M2b-1）：注册 /remote/session 路由（须在 ready 前）
      remoteControlService.attach(this.server);
      // DLNA 收端 DMR（M2b-3）：注册描述/控制路由（须在 ready 前），SSDP 于 onReady 启动
      dlnaReceiverService.attach(this.server);

      await this.server!.ready(); // Finalize server setup
      if (isDev || configManager.debug) this.server!.swagger(); // swagger documentation
      await this.server!.listen({ port: this.PORT, host: '0.0.0.0' });
    } catch (error) {
      // 打印完整堆栈以便定位启动期错误（如 music 解析源调用链）
      logger.error(`Fastify Service Start Failed: ${(error as Error)?.message ?? String(error)}`);
      if (error instanceof Error && error.stack) logger.error(error.stack);
    }

    return this.status();
  }

  public async stop(): Promise<boolean> {
    if (this.server) {
      try {
        remoteControlService.close(); // 关闭手机遥控 WS
        dlnaReceiverService.close(); // 关闭 DLNA 收端 SSDP
        this.server.server.close();
        await this.server.close();
        this.server = null;
      } catch (error) {
        logger.error(`Fastify Service Stop Failed: ${(error as Error).message}`);
      }
    }

    return !this.status();
  }

  public async restart(): Promise<boolean> {
    if (this.server) return true;

    try {
      await this.stop();
      await this.start();
    } catch (error) {
      logger.error(`Fastify Service Restart Failed: ${(error as Error).message}`);
    }

    return this.status();
  }

  public status(): boolean {
    return !!this.server;
  }

  private async registerHandlers(): Promise<void> {
    this.server!.setErrorHandler((error: FastifyError, req: FastifyRequest, reply: FastifyReply) => {
      req.log.error(`Fastify Service Uncaught Exception: ${error.message}`);

      const statusCode = error.statusCode ?? 500;

      return reply.code(statusCode).send({
        code: -1,
        msg: statusCode >= 500 && isDev ? 'Internal Server Error' : error.message,
        data: error.validation,
      });
    });

    // 根路径/静态资源 404 时给出可读提示（而非 Fastify 默认裸 404）：
    // 常见原因是打包产物缺少 out/renderer（构建/安装版本不匹配），便于远程排查。
    this.server!.setNotFoundHandler(async (req: FastifyRequest, reply: FastifyReply) => {
      const url = req.url.split('?')[0];
      if (url === '/' || url === '/index.html' || url.startsWith('/assets/')) {
        // 列出全部候选路径及存在性，远程一眼定位缺哪一份产物
        const probes = await Promise.all(
          rendererCandidates().map(async (candidate) => ({
            path: candidate,
            exists: await pathExist(candidate),
          })),
        );
        const probeHtml = probes
          .map((p) => `<li><code>${p.path}</code> — ${p.exists ? '存在 ✓' : '缺失 ✗'}</li>`)
          .join('');
        reply
          .code(404)
          .type('text/html; charset=utf-8')
          .send(
            '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>zyfun</title></head>' +
              '<body style="font-family:sans-serif;background:#0f1420;color:#e8eaf0;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">' +
              '<div style="text-align:center;max-width:720px"><h2>渲染页面资源未找到 (404)</h2>' +
              '<p>Fastify 服务已启动，但以下 renderer 静态资源候选路径均不存在：</p>' +
              `<ul style="text-align:left;color:#9aa4b5;font-size:13px;line-height:1.8">${probeHtml}</ul>` +
              '<p style="color:#9aa4b5">请使用当前代码重新执行 <code>pnpm build</code> 后重新打包安装，<br>' +
              '或确认安装的 deb 与当前版本一致，并重启 zyfun-server 服务。</p></div></body></html>',
          );
        return;
      }
      // 其余路径保持 Fastify 默认 404 JSON 行为（API 客户端兼容）
      reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `Route ${req.method}:${url} not found` });
    });
  }

  private async registerHooks(): Promise<void> {
    // Bearer token 鉴权：仅当 ZYFUN_API_TOKEN 配置时启用，保护 /api/* 路由
    const apiToken = process.env.ZYFUN_API_TOKEN;
    if (apiToken) {
      this.server!.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
        // 静态资源、swagger 文档、健康检查不鉴权
        const url = req.url.split('?')[0];
        if (url === '/' || url.startsWith('/assets/') || url === '/docs' || url.startsWith('/docs/')) {
          return;
        }
        // 仅 /api/* 需要鉴权
        if (!url.startsWith('/api/')) return;

        const auth = req.headers.authorization || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
        if (token !== apiToken) {
          return reply.code(401).send({ code: -1, msg: 'Unauthorized', data: null });
        }
      });
      logger.info('API bearer token authentication enabled');
    }

    this.server!.addHook('onTimeout', async (req: FastifyRequest, reply: FastifyReply) => {
      req.log.warn(`Fastify Response Timeout: ${req.url}`);

      return reply.code(408).send({
        code: -1,
        msg: 'Request Timeout',
        data: null,
      });
    });
  }

  private async registerPlugins(): Promise<void> {
    // Register CORS
    // origin: true 回显请求的具体 Origin（而非通配符 *），配合 credentials: true
    // 满足前端 withCredentials: true（credentials mode: include）时浏览器对
    // Access-Control-Allow-Origin 不能为通配符的规范要求，Web/Server 模式跨域必需。
    await this.server!.register(fastifyCors, {
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      origin: true,
      credentials: true,
    });

    // Register multipart
    await this.server!.register(fastifyMultipart);

    // Register static file serving for renderer
    // 桌面/服务器模式都托管页面，局域网浏览器可访问（dev 下 out/renderer 可能缺失，缺失则跳过）。
    // 打包后 process.cwd() 不是项目根目录（AppImage/deb 启动目录不定），必须按 app.getAppPath()
    // （打包后为 resources/app.asar，内含 out/renderer）解析，dev 下两者等价。
    const rendererRoot = await resolveRendererRoot();
    if (rendererRoot) {
      await this.server!.register(fastifyStatic, {
        root: rendererRoot,
        prefix: '/',
        decorateReply: false,
      });
      logger.info(`Serving renderer static files from ${rendererRoot}`);
    } else {
      logger.warn(`Renderer static files not found (cwd=${process.cwd()}), skip static serving`);
    }

    // Register cache
    this.server!.decorate('cache', CacheService);

    // Register swagger
    if (isDev || configManager.debug) {
      await this.server!.register(fastifySwagger, {
        openapi: {
          openapi: '3.1.0',
          info: {
            title: `${APP_NAME} api`,
            description: 'The Swagger API documentation for the project',

            version: APP_VERSION,
            license: {
              name: 'License',
              url: 'https://www.gnu.org/licenses/agpl-3.0.html',
            },
          },
          externalDocs: {
            url: 'https://swagger.io',
            description: 'Find out more about Swagger',
          },
          servers: [
            {
              url: 'http://127.0.0.1:9978',
              description: 'Development server',
            },
          ],
        },
      });

      await this.server!.register(fastifySwaggerUi, {
        routePrefix: '/docs',
        uiConfig: {
          docExpansion: 'list',
          deepLinking: true,
          filter: true,
        },
      });
    }
  }

  private async registerSchemas(): Promise<void> {
    this.server!.addSchema({ ...ResponseSuccessSchema, $id: Schema.ApiReponseSuccess });
    this.server!.addSchema({ ...ResponseErrorSchema, $id: Schema.ApiReponseError });
    this.server!.addSchema({ ...ResponseRedirectSchema, $id: Schema.ApiReponseRedirect });
  }

  private async registerRoutes(): Promise<void> {
    const config = {
      routeTimeout: 0,
      routeTimeoutMessage: JSON.stringify({ code: 408, msg: 'Request Timeout' }),
      routeTimeoutGracefully: true, // Trigger onResponse hook even after timeout
    };

    const routes = routeModules;
    for (const { plugin, prefix } of routes) {
      await this.server!.register(plugin, prefix ? { ...config, prefix } : { ...config });
    }
  }

  private createLogStream(): Writable {
    return new Writable({
      write: (chunk: Buffer, _encoding, callback) => {
        try {
          const logData = JSON5.parse(chunk.toString());

          // Pino: trace=10, debug=20, info=30, warn=40, error=50, fatal=60
          const level = logData.level as number;
          const message = logData.msg || '';

          if (level >= 50) {
            logger.error(message);
          } else if (level >= 40) {
            logger.warn(message);
          } else if (level >= 30) {
            logger.info(message);
          } else if (level >= 20) {
            logger.debug(message);
          } else if (level >= 10) {
            logger.silly(message);
          } else {
            logger.debug(message);
          }
        } catch {
          logger.debug(chunk.toString());
        }
        callback();
      },
    });
  }
}

export const fastifyService = FastifyService.getInstance();
