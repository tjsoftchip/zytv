# 双模式架构蓝图（Server Web + Kodi TV）

本分支 `feat/server-tv-mode` 在不破坏桌面模式的前提下，为项目增加两种运行形态：

1. **Server/Headless 模式**：部署到 Ubuntu Server，对外提供 Web 服务，用户通过浏览器使用全部功能（类 MoonTVPlus）。
2. **Kodi TV 模式**：在无完整桌面环境的 Ubuntu 系统上运行，接 HDMI 电视，用遥控器交互（类 Kodi）。

## 一、共享底座（Phase 1）

### 1.1 Headless 启动分支

新增环境变量 `ZYFUN_HEADLESS=true`，在 `src/main/index.ts` 的 `setupReady()` 入口加分支：

- headless 模式：跳过 `windowService.createMainWindow()` / `trayService` / `menuService`，只保留 `fastifyService.start()`。
- 桌面模式：代码路径完全不变，零影响。

判定标志：`isHeadless` 导出自 `src/main/utils/systemInfo.ts`。

### 1.2 解耦 websearch 对 BrowserWindow 的依赖

`src/main/services/FastifyService/routes/v1/aigc/utils/tools/websearch/provider.ts` 的 `search()` 方法：

- headless 模式：直接用 `request` fetch Bing 搜索页 HTML，不创建 BrowserWindow。
- 桌面模式：走原 `searchService.openUrlInSearchWindow()` 路径。

**降级说明**：headless 模式下 AI 联网搜索丢失 JS 渲染能力，搜索结果质量可能下降。这是可接受的降级。

### 1.3 解耦 system/cdp 路由

`src/main/services/FastifyService/routes/v1/system/cdp.ts`：

- headless 模式：返回 `503 CDP sniffing is not available in headless mode`。
- 桌面模式：走原 CDP 嗅探路径。

**降级说明**：headless 模式下网页嗅探/CDP 截图不可用。Server 模式用户通常复用已配好的站点，嗅探主要用于配置新站点。

## 二、需求一：Server Web 化（Phase 2）

### 2.1 Fastify 静态托管渲染产物

`src/main/services/FastifyService/index.ts` 的 `registerPlugins()`：

- headless 模式：注册 `@fastify/static`，root 指向 `out/renderer`，prefix `/`。
- 桌面模式：不注册，渲染产物由 `BrowserWindow.loadURL` 加载。

用户通过浏览器访问 `http://server:port/` 即可看到主界面。

### 2.2 渲染层桥接适配层 bridge.ts

`src/renderer/src/utils/bridge.ts` 提供 IPC/HTTP 双路径：

- `bridge.isElectron` 判定运行环境。
- 桌面模式：走 `window.electron.ipcRenderer.invoke()`。
- Web 模式：走对应 HTTP 端点或返回降级值。

已替换 26 个文件 97 处 `window.electron.ipcRenderer` 直接调用为 `bridge` 抽象。残留的 IPC channel（UPDATE\_\*、WINDOW_DESTROY、APP_QUIT 等）已用 `if (bridge.isElectron)` 包一层。

### 2.3 API 鉴权中间件

`src/main/services/FastifyService/index.ts` 的 `registerHooks()`：

- 环境变量 `ZYFUN_API_TOKEN` 配置时启用 Bearer token 鉴权。
- 仅 `/api/*` 路由需要鉴权，静态资源/swagger/健康检查不鉴权。

### 2.4 部署流程

```bash
# 1. 构建（headless 模式）
ZYFUN_HEADLESS=true pnpm build

# 2. 启动
ZYFUN_HEADLESS=true ZYFUN_API_TOKEN=your-secret ./zyfun

# 3. 访问
# 浏览器打开 http://server:9978/
# API 调用带 Authorization: Bearer your-secret
```

## 三、需求二：Kodi TV 模式（Phase 3）

### 3.1 TV 焦点管理基础设施

自研轻量焦点管理，不引入额外 npm 依赖：

- `src/renderer/src/tv/focus.ts`：焦点栈与空间导航核心，维护可焦点元素的双向链表，支持方向键移动。
- `src/renderer/src/tv/focusableDirective.ts`：Vue 指令 `v-focusable`，自动注册/注销元素到焦点栈。
- `src/renderer/src/tv/keymap.ts`：遥控器键码映射 + 全局键盘事件转换器，将方向键/确认/返回转换为语义事件。

### 3.2 TV 专用页面

新增 `src/renderer/src/pages-tv/` 目录，TV 专用页面：

- `Home.vue`：TV 首页，大卡片网格菜单。
- `Film.vue`：影视分类页。
- `List.vue`：影视列表页，海报卡片网格。
- `Detail.vue`：影视详情页，集数列表。
- `Player.vue`：TV 播放器，全屏视频 + 控制按钮。

### 3.3 路由模式分支

`src/renderer/src/router/index.ts` 新增 `isTvMode()`：

- URL 带 `?mode=tv` 时返回 true。
- router 创建时根据此值决定用桌面路由还是 TV 路由。

`src/renderer/src/router/modules/tv.ts` 定义 TV 路由表。

### 3.4 TV 主题样式

`src/renderer/src/style/tv-theme.less`：

- 大字体（body 24px，title 48px）。
- 大间距（xs 8px，xl 48px）。
- 高对比（深色背景，白色文本）。
- 焦点高亮（4px 实线边框 + 轻微阴影）。

### 3.5 遥控器键码映射

`src/main/index.ts` 的 `main()` 里根据 `isTvMode()` 挂载 `installTvKeymap()`：

- 方向键 → 焦点移动。
- Enter → 激活焦点元素。
- Escape/Backspace → 返回上一级。
- 输入框内方向键不触发焦点跳转。

### 3.6 部署流程

```bash
# 1. Ubuntu Server 安装最小桌面
sudo apt install xorg openbox

# 2. 配置 openbox 自启 zyfun
echo './zyfun &' >> ~/.config/openbox/autostart

# 3. 启动 X 会话
startx

# 4. 接 HDMI 电视，用 USB/蓝牙遥控器交互
```

## 四、构建命令（Phase 4）

`package.json` 新增 scripts：

- `pnpm dev:server`：headless 模式开发。
- `pnpm dev:tv`：TV 模式开发。
- `pnpm build:server`：headless 模式构建。
- `pnpm build:tv`：TV 模式构建。

## 五、功能一致性矩阵

| 功能               | 桌面模式                    | Server/Web 模式             | TV 模式                     |
| ------------------ | --------------------------- | --------------------------- | --------------------------- |
| 影视搜索/播放      | ✅                          | ✅                          | ✅                          |
| 直播/IPTV          | ✅                          | ✅                          | ✅                          |
| 解析线路           | ✅                          | ✅                          | ✅                          |
| AI 对话            | ✅                          | ✅ (SSE 流式)               | ✅                          |
| 历史/收藏          | ✅                          | ✅                          | ✅                          |
| 插件管理           | ✅                          | ✅                          | ✅                          |
| 设置               | ✅                          | ✅                          | ✅                          |
| AI 联网搜索        | ✅ (Electron Chromium 渲染) | ⚠️ (降级为 fetch)           | ⚠️ (降级为 fetch)           |
| 网页嗅探/CDP 截图  | ✅ (puppeteer-in-electron)  | ❌ (无 BrowserWindow)       | ❌ (无 BrowserWindow)       |
| 系统级快捷键       | ✅ (globalShortcut)         | ❌ (无窗口，无意义)         | ❌ (无窗口，无意义)         |
| 托盘/菜单          | ✅                          | ❌ (headless 不需要)        | ❌ (headless 不需要)        |
| 本地文件选择对话框 | ✅ (dialog.showOpenDialog)  | ❌ (Server 上无桌面)        | ❌ (Server 上无桌面)        |
| 调用外部播放器     | ✅ (IPC CALL_PLAYER)        | ❌ (浏览器不能启动本地 exe) | ❌ (浏览器不能启动本地 exe) |

## 六、后续工作

### 6.1 短期（1-2 周）

- 完善 TV 页面：Live/Parse/Setting 页面目前复用 Home 骨架，需要独立实现。
- TV 模式播放器集成：目前用原生 `<video>`，需要集成 ArtPlayer/xgplayer 并适配遥控器控制。
- TV 模式搜索：需要实现 TV 友好的搜索输入界面（虚拟键盘 or 语音输入）。

### 6.2 中期（1-2 月）

- Server 模式容器化：提供 Dockerfile，支持 `docker run` 一键部署。
- Server 模式 HTTPS：提供 TLS 证书配置，支持 HTTPS 访问。
- TV 模式 Android TV 移植：探索 Capacitor/Cordova 打包到 Android TV 平台。

### 6.3 长期

- Server 模式多用户：目前单用户，需要扩展为多用户隔离。
- TV 模式语音控制：集成语音识别 SDK，支持语音搜索/控制。
- TV 模式 HDMI-CEC：探索 HDMI-CEC 协议，支持电视遥控器直接控制 zyfun。

## 七、验证

```bash
# 桌面模式（现有功能零影响）
pnpm dev

# Server 模式
pnpm dev:server
# 浏览器访问 http://localhost:9978/

# TV 模式
pnpm dev:tv
# 浏览器访问 http://localhost:5173/?mode=tv
```

Lint/test/format：

```bash
pnpm lint
pnpm test
pnpm format
```
