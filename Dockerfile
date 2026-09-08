# syntax=docker/dockerfile:1.7
#
# zyfun Server 模式容器镜像（M0-2：支持 multi-arch x64/arm64）
#
# 用法：
#   docker buildx build --platform linux/amd64,linux/arm64 -t zyfun:server .
#   docker run -d \
#     --name zyfun \
#     -p 9978:9978 \
#     -e ZYFUN_API_TOKEN=your-secret \
#     -v zyfun-data:/var/lib/zyfun \
#     zyfun:server
#
# 浏览器访问 http://server:9978/ 即可使用 Web 前端。
# API 调用需在请求头带 Authorization: Bearer your-secret。
# 媒体直通（本地影视库 / 硬解）参考仓库根 docker-compose.yml 模板。
#
# 说明：
# Electron 在 headless 模式下仍需要基础 X 库（libgtk、libnss）链接，
# 但通过 ZYFUN_HEADLESS=true 跳过窗口创建，不启动 X server。
# 数据目录 /var/lib/zyfun 持久化数据库、配置、日志。

ARG NODE_VERSION=24

# ===== Stage 1: 构建 =====
FROM node:${NODE_VERSION}-bookworm AS builder

ENV PNPM_HOME=/opt/pnpm \
    PATH=/opt/pnpm:$PATH \
    CI=true

# 装包工具
RUN corepack enable && corepack prepare pnpm@11.8.0 --activate

WORKDIR /app

# 先装依赖（利用 Docker 层缓存）
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ ./patches/
RUN pnpm install --frozen-lockfile

# 再拷源码构建
COPY . .
# 构建期固定 VITE_API_PORT=9978 等变量（无 .env 时 Fastify 会绑随机端口，破坏 EXPOSE/健康检查）
RUN cp .env.example .env && pnpm build:server

# ===== Stage 2: 运行 =====
FROM node:${NODE_VERSION}-bookworm-slim AS runtime

# Electron 运行时依赖（headless 仍需链接 libgtk/libnss 等）
RUN apt-get update && apt-get install -y --no-install-recommends \
        libgtk-3-0 \
        libnotify4 \
        libnss3 \
        libxss1 \
        libxtst6 \
        xdg-utils \
        libatspi2.0-0 \
        libdrm2 \
        libgbm1 \
        libxkbcommon0 \
        libasound2 \
    && rm -rf /var/lib/apt/lists/*

# 非 root 运行
RUN groupadd -r zyfun && useradd -r -g zyfun -G audio,video zyfun

# 数据目录
RUN install -d -o zyfun -g zyfun /var/lib/zyfun
ENV ZYFUN_DATA_DIR=/var/lib/zyfun

WORKDIR /app

# 拷贝构建产物（out/ 包含 main/preload/renderer）
COPY --from=builder /app/out ./out
# 拷 package.json（运行时读 dependencies 解析路径）+ node_modules
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
# 资源文件（ffmpeg/ffprobe 等二进制）
COPY --from=builder /app/resources ./resources

USER zyfun

# Server 模式环境变量
ENV ZYFUN_HEADLESS=true \
    NODE_ENV=production \
    ELECTRON_DISABLE_SANDBOX=1 \
    ELECTRON_DISABLE_SECURITY_WARNINGS=true

EXPOSE 9978

# 健康检查：Fastify 根路径返回渲染层 index.html
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:9978/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" || exit 1

# 启动：用 electron 运行 main 入口（ZYFUN_HEADLESS=true 跳过窗口创建，只起 Fastify）
CMD ["node_modules/.bin/electron", "out/main/index.js"]
