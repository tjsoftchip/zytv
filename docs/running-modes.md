# zyfun 运行模式指南

本项目在 `feat/server-tv-mode` 分支上支持三种运行模式，共用一套代码，通过环境变量和 URL 参数切换。

## 模式总览

| 模式 | 启动命令 | 用户访问方式 | 适用场景 |
|------|---------|------------|---------|
| 桌面模式（默认） | `pnpm dev` | Electron 窗口 | 本地日常使用、开发调试 |
| Server / Headless 模式 | `pnpm dev:server` | 浏览器访问 `http://server:9978/` | Ubuntu Server 部署、对外 Web 服务 |
| Kodi TV 模式 | `pnpm dev:tv` | HDMI 电视 + 遥控器 | 电视终端、无完整桌面环境 |

## 一、桌面模式（默认）

原有 Electron 桌面应用模式，代码路径完全不变。

### 开发

```bash
pnpm install          # 首次安装依赖
pnpm dev              # 启动开发服务器，自动打开 Electron 窗口
```

- Fastify HTTP 服务监听 `http://127.0.0.1:9978`（端口由 `.env` 的 `VITE_API_PORT` 控制）。
- Electron 主窗口加载渲染层，前端通过 HTTP 调用后端 API。
- 系统级功能（托盘、菜单、全局快捷键、原生文件对话框）全部可用。

### 生产构建

```bash
pnpm build            # typecheck + electron-vite build
pnpm build:win        # 构建 Windows 安装包（AppImage/nsis）
pnpm build:mac        # 构建 macOS（dmg/zip）
pnpm build:linux      # 构建 Linux（AppImage/deb/rpm）
```

产物在 `dist/` 目录。

### 测试

```bash
pnpm test             # vitest run --silent，5 项目（main/renderer/shared/scripts）
pnpm test:main        # 仅主进程测试
pnpm test:renderer    # 仅渲染层测试
pnpm test:shared      # 仅共享模块测试
pnpm test:watch       # 监听模式
pnpm test:coverage    # �覆盖率报告
```

### 质量检查

```bash
pnpm lint             # eslint --max-warnings 0（零容忍）
pnpm stylelint        # 样式检查
pnpm typecheck        # tsgo + vue-tsc 类型检查
pnpm format           # prettier 格式化
pnpm build:check      # lint + test（提交前必跑）
```

## 二、Server / Headless 模式

在无桌面环境的服务器上运行，对外提供 Web 服务。用户通过浏览器使用全部功能。

### 开发

```bash
pnpm dev:server       # 等价于 ZYFUN_HEADLESS=true ELECTRON_DISABLE_SANDBOX=1 electron-vite dev
```

**前置条件**：必须先复制 `.env.example` 为 `.env`（否则 `VITE_API_PORT` 为 undefined，Fastify 会监听随机端口而非 9978）：

```bash
cp .env.example .env
```

启动后：
- 跳过 `BrowserWindow` / 托盘 / 菜单创建。
- Fastify 监听 `0.0.0.0:9978`，对外可访问。
- `ELECTRON_DISABLE_SANDBOX=1` 禁用 SUID sandbox（Ubuntu 上 chrome-sandbox 需 root:root + 4755 权限，否则启动即 FATAL 退出；headless 无窗口 UI，sandbox 防护价值有限）。
- 渲染产物通过 `@fastify/static` 托管在 `/`。

**dev 模式访问地址**：
- 渲染层（Vite dev server，实时 HMR）：`http://localhost:5173/`
- Fastify 静态托管（需 `pnpm build:server` 已产出 `out/renderer`）：`http://localhost:9978/`

> 注意：`dev:server` 下 `out/renderer` 可能不存在或为旧产物（electron-vite dev 的渲染层走 5173 dev server）。要看完整前端，dev 阶段访问 5173；生产部署访问 9978。

### 验证清单

```bash
# 1. 服务是否启动
curl http://127.0.0.1:9978/ | head -5

# 2. API 是否可用（无鉴权时）
curl http://127.0.0.1:9978/api/v1/film/site/active

# 3. API 是否可用（配置了 ZYFUN_API_TOKEN 时）
curl -H "Authorization: Bearer your-secret" \
     http://127.0.0.1:9978/api/v1/film/site/active

# 4. Swagger 文档（仅 debug 模式）
curl http://127.0.0.1:9978/docs
```

### 启用 API 鉴权

```bash
ZYFUN_HEADLESS=true \
ZYFUN_API_TOKEN=your-secret-token \
pnpm dev:server
```

- 仅 `/api/*` 路由需要 Bearer token。
- 静态资源（`/`、`/assets/`）、Swagger（`/docs`）不鉴权。
- 前端请求需在 header 带 `Authorization: Bearer your-secret-token`。

### 生产构建与运行

```bash
pnpm build:server          # 等价于 ZYFUN_HEADLESS=true pnpm build（typecheck + electron-vite build）
pnpm build:linux:server    # 构建 Linux 安装包（AppImage + deb，不含 rpm，x64 + arm64）
pnpm build:linux:server:x64  # 仅 x64

# 运行构建产物
ZYFUN_HEADLESS=true \
ZYFUN_API_TOKEN=your-secret \
./zyfun              # Linux AppImage 或可执行文件
```

> **rpm 构建失败说明**：`pnpm build:linux`（含 rpm 目标）需要系统安装 `rpmbuild` 工具（`sudo apt-get install rpm`），缺失时 rpm 目标构建失败（AppImage/deb 仍会成功）。Ubuntu Server 部署用 deb/AppImage 即可，推荐 `pnpm build:linux:server`（不含 rpm）。

### Docker 一键部署

```bash
# 构建镜像
docker build -t zyfun:server .

# 运行容器
docker run -d \
  --name zyfun \
  -p 9978:9978 \
  -e ZYFUN_API_TOKEN=your-secret \
  -v zyfun-data:/var/lib/zyfun \
  zyfun:server

# 健康检查
docker inspect --format '{{.State.Health.Status}}' zyfun

# 查看日志
docker logs -f zyfun

# 停止与清理
docker stop zyfun && docker rm zyfun
```

- 镜像基于 `node:24-bookworm-slim`，包含 Electron 运行时依赖。
- 数据持久化在 `/var/lib/zyfun`（数据库、配置、日志）。
- 健康检查走 `http://127.0.0.1:9978/`。
- 已内置 `ELECTRON_DISABLE_SANDBOX=1`（容器内无 SUID sandbox 权限，必须禁用）。

### Headless 模式功能降级说明

| 功能 | 状态 | 说明 |
|------|------|------|
| 影视/直播/解析/AI/历史/收藏 | ✅ 完整 | HTTP API + Web 前端 |
| AI 联网搜索 | ⚠️ 降级 | 用 `fetch` 替代 Chromium 渲染，JS 渲染类站点结果质量下降 |
| 网页嗅探 / CDP 截图 | ❌ 不可用 | 依赖 `BrowserWindow`，headless 模式返回 503 |
| 系统快捷键 / 托盘 / 菜单 | ❌ 不可用 | 无窗口，无意义 |
| 原生文件对话框 | ❌ 不可用 | Server 无桌面，改用 Web `<input type="file">` |
| 调用外部播放器 | ❌ 不可用 | 浏览器不能启动本地 exe |

## 三、Kodi TV 模式

在无完整桌面环境的 Ubuntu 系统上运行，接 HDMI 电视，用遥控器交互。

### 开发

```bash
pnpm dev:tv          # 等价于 electron-vite dev -- --mode=tv
```

浏览器访问 `http://localhost:5173/?mode=tv`（Vite dev server 端口）即可看到 TV 界面。
# 生产构建后通过参数启动                                                                                                                                                                                                          
    ./zyfun --mode=tv
# 或通过环境变量                                                                                                                                                                                                                  
    ZYFUN_TV_MODE=true ./zyfun
### TV 模式判定逻辑

- URL 带 `?mode=tv` 参数时，`isTvMode()` 返回 `true`。
- 路由表切换为 `tvRouterList`（`src/renderer/src/router/modules/tv.ts`）。
- `main.ts` 加载 `tv-theme.less` 主题并安装 `installTvKeymap()` 键盘映射。
- 页面元素用 `v-focusable` 指令注册到焦点栈。

### 遥控器键码映射

| 遥控器按键 | 键盘事件 | 语义动作 |
|-----------|---------|---------|
| 方向键上 | `ArrowUp` | 焦点上移 |
| 方向键下 | `ArrowDown` | 焦点下移 |
| 方向键左 | `ArrowLeft` | 焦点左移 |
| 方向键右 | `ArrowRight` | 焦点右移 |
| OK / 确认 | `Enter` | 激活焦点元素（`el.click()`） |
| 返回 | `Escape` / `Backspace` | 触发 `tv:back` 事件，路由后退 |
| Android TV DPAD | `KEYCODE_DPAD_*` | 浏览器层面已转为 ArrowUp 等 |

输入框内（`<input>` / `<textarea>` / `contenteditable`）方向键不触发焦点跳转，仅 `Escape` 让焦点离开。

### TV 页面结构

```
src/renderer/src/pages-tv/
├── Home.vue       # TV 首页，大卡片菜单网格
├── Film.vue       # 影视分类页
├── List.vue       # 影视列表页，海报卡片网格
├── Detail.vue     # 影视详情页，集数列表
├── Player.vue     # TV 播放器，ArtPlayer 集成 + 遥控器控制
├── Live.vue       # 直播频道列表
├── Parse.vue      # URL 解析输入 + 结果列表
└── Setting.vue    # 设置分组展开 + 布尔值切换
```

### TV 播放器控制

Player.vue 集成 ArtPlayer，焦点可控按钮：

| 按钮 | 动作 |
|------|------|
| 播放/暂停 | `togglePlay()` |
| 快退 10s | `seek(-10)` |
| 快进 10s | `seek(10)` |
| 音量减 | `changeVolume(-0.1)` |
| 音量加 | `changeVolume(0.1)` |
| 静音 | `toggleMute()` |
| 字幕 | `toggleSubtitle()` |

ArtPlayer 配置 `lock: true` 锁定控制条，避免遥控器误触。

### Ubuntu Server 部署流程

```bash
# 1. 安装最小桌面环境（约 200MB，不含 GNOME/KDE）
sudo apt install xorg openbox

# 2. 构建 TV 模式
pnpm build:tv

# 3. 配置 openbox 自启 zyfun
mkdir -p ~/.config/openbox
echo './zyfun &' >> ~/.config/openbox/autostart

# 4. 接 HDMI 电视，启动 X 会话
startx

# 5. 用 USB/蓝牙遥控器交互（映射为键盘事件）
```

## 四、环境变量参考

| 变量 | 默认值 | 作用 |
|------|-------|------|
| `ZYFUN_HEADLESS` | （未设置） | `true` 时启用 headless 模式，跳过窗口创建 |
| `ZYFUN_API_TOKEN` | （未设置） | 配置后启用 Bearer token 鉴权，保护 `/api/*` |
| `ELECTRON_DISABLE_SANDBOX` | （未设置） | `1` 时禁用 SUID sandbox（headless/容器必须设置，否则 Ubuntu 上启动即 FATAL） |
| `VITE_API_PORT` | `9978` | Fastify HTTP 服务端口（来自 `.env`，缺失时监听随机端口） |
| `VITE_API_URL` | `http://127.0.0.1:9978` | 渲染层调用后端的 base URL |
| `VITE_API_URL_PREFIX` | `/api` | API 路由前缀 |
| `NODE_ENV` | `development` | `production` 时启用生产优化 |

**必须存在 `.env` 文件**：`pnpm dev:server` / `pnpm build` 依赖 `.env` 中的 `VITE_API_PORT` / `VITE_API_URL`。首次使用前执行 `cp .env.example .env`（`.env` 已被 gitignore，不入库）。

## 五、验证流程（提交前必跑）

```bash
# 1. 依赖安装（首次或依赖变更后）
pnpm install

# 2. 类型检查
pnpm typecheck        # tsgo + vue-tsc

# 3. Lint（零容忍）
pnpm lint             # eslint --max-warnings 0
pnpm stylelint        # 样式检查

# 4. 测试
pnpm test             # vitest run --silent

# 5. 格式化
pnpm format           # prettier --write .

# 6. 综合检查（等价于 lint + test）
pnpm build:check
```

任一步骤失败则不可提交。修复后重新跑全流程。

## 六、模式切换对照

| 操作 | 桌面模式 | Server 模式 | TV 模式 |
|------|---------|------------|--------|
| 启动 | `pnpm dev` | `pnpm dev:server` | `pnpm dev:tv` |
| 构建 | `pnpm build` | `pnpm build:linux:server` | `pnpm build:tv` |
| 访问 | Electron 窗口 | `http://server:9978/`（dev 阶段 5173） | `http://localhost:5173/?mode=tv` |
| 焦点导航 | 鼠标 | 鼠标 | 方向键 + OK |
| 播放器 | ArtPlayer / xgplayer | ArtPlayer / xgplayer | ArtPlayer（lock 模式） |
| 系统集成 | 全可用 | 不可用 | 不可用 |
| �鉴权 | 无 | Bearer token | 无（本地） |

## 七、故障排查

### SUID sandbox 启动即 FATAL 退出

Ubuntu 上 Electron 启动报 `The SUID sandbox helper binary was found, but is not configured correctly`：

- 原因：`chrome-sandbox` 需 root:root 所有 + 4755 权限，普通用户环境通常不满足。
- 解决：headless/Server 模式用 `pnpm dev:server`（已内置 `ELECTRON_DISABLE_SANDBOX=1`）；生产运行前设置 `ELECTRON_DISABLE_SANDBOX=1`。
- 如需保留 sandbox：`sudo chown root:root node_modules/electron/dist/chrome-sandbox && sudo chmod 4755 node_modules/electron/dist/chrome-sandbox`（注意 pnpm install 后权限会重置）。

### Fastify 监听随机端口而非 9978

- 原因：`.env` 缺失，`VITE_API_PORT` 为 undefined。
- 解决：`cp .env.example .env` 后重启。

### Fastify 启动失败

```bash
# 端口被占用？
lsof -i :9978

# 查看日志
tail -f ~/zyfun-data/log/*.log
```

### TV 模式焦点不工作

- 确认 URL 带 `?mode=tv`。
- 检查 `document.body.classList.contains('tv-mode')` 是否为 `true`。
- 硤认元素是否有 `v-focusable` 指令。

### Server 模式浏览器访问 401

- 确认 `ZYFUN_API_TOKEN` 是否设置。
- 请求头是否带 `Authorization: Bearer <token>`。
- 静态资源（`/`、`/assets/`）不需要鉴权，API 才需要。

### Docker 容器无法启动

```bash
# 查看容器日志
docker logs zyfun

# 端口映射是否正确
docker port zyfun

# 健康检查状态
docker inspect --format '{{.State.Health.Status}}' zyfun
```
