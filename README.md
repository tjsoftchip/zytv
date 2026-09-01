<div align="center">

# 🎬 zytv

**一款免费、极简、全能的跨平台影音管家**

一站式管理 T1-T4 全类型影视资源，内置多核播放器随心切换，支持桌面 / Server / TV 三种运行模式。用观影发现世界！

[![GitHub Release](https://img.shields.io/github/v/release/tjsoftchip/zytv?label=Release&logo=github)](https://github.com/tjsoftchip/zytv/releases)
[![GitHub License](https://img.shields.io/github/license/tjsoftchip/zytv?label=License&logo=gnu)](https://github.com/tjsoftchip/zytv/blob/main/LICENSE.txt)

</div>

## 📖 软件介绍

zytv 是基于 [zyfun](https://github.com/Hiram-Wong/zyfun) 深度定制的跨平台影音播放工具，延续了原项目的极简理念与强大的资源聚合能力，并在此基础上：

- 新增 **TV 模式**：面向电视终端的遥控器交互界面，支持 HDMI 电视 + 遥控器使用
- 新增 **Server / Headless 模式**：可在无桌面环境的服务器上运行，浏览器访问全部功能
- 新增 **DLNA 投屏**：局域网发现电视/音箱设备，一键投屏播放
- 新增 **TVBox 网关**：将本机影视源/解析源/直播以 TVBox 标准格式输出，Android 端 TVBox 类 App 可直接接入
- 新增 **极简门户（legacy）**：服务端渲染纯 HTML，老电视自带浏览器可直接使用

<details>
<summary>展开查看软件截图</summary>

|                    影视                     |                   直播                   |
| :-----------------------------------------: | :--------------------------------------: |
|  ![影视](docs/assets/images/app-film.png)   | ![直播](docs/assets/images/app-live.png) |
|                  **历史**                   |                 **播放**                 |
| ![历史](docs/assets/images/app-history.png) | ![播放](docs/assets/images/app-play.png) |

</details>

## ✨ 功能特性

- **全类型资源聚合**：支持 T1-T4 全类型资源（XML / JSON / CatVod / DrPy / Alist 等），内置多核播放器随心切换
- **三模式一体**：桌面（默认）/ Server（headless）/ TV 三种运行模式共用一套代码，环境变量与 URL 参数一键切换
- **TV 模式遥控交互**：方向键焦点导航、软键盘拼音搜索（支持多音字）、跳片头/片尾记录点、播放源测速、DLNA 投屏
- **Server 模式**：无桌面服务器部署，浏览器使用全部功能，支持 Bearer token 鉴权与 Docker 一键部署
- **TVBox 网关**：输出标准 TVBox 配置，Android 端 App 直接填地址接入
- **极简门户**：老电视浏览器零 JS 访问
- **独家老板键**：一键隐身，摸鱼无忧
- **跨平台**：Windows / macOS / Linux

## 🌴 注意事项

- 强烈倡导合法观影，本软件仅作为**播放工具**，不涉及资源存储或分发。
- 仅供个人学习交流之用，24 小时内请自觉卸载，勿作商业用途。
- 在开始使用前，请务必详读并同意用户协议，确保遵守相关规定。
- 本项目为个人学习项目，请在遵守当地法律法规的前提下使用。

## 💻 跨平台说明

- **MacOS**:
  - 数据库/文件/插件/日志 路径: `~/Library/Application Support/zyfun/`
  - 二进制 路径: `~/.zy/bin/`
- **Linux**:
  - 数据库/文件/插件/日志 路径: `~/.config/zyfun/`
  - 二进制 路径: `~/.zy/bin/`
- **Windows**:
  - 数据库/文件/插件/日志 路径: `%USERPROFILE%\AppData\Roaming\zyfun\`
  - 二进制 路径: `%USERPROFILE%\.zy\bin\`

## 🛠️ 下载安装

> **最低要求**: 和 chromium 内核要求保持一致

| 操作系统 | x64 | arm64 | 发行版 | 最低要求 |
| :------: | :-: | :---: | ------ | -------- |
| Windows  | ✅  |  ✅   | [GitHub Releases](https://github.com/tjsoftchip/zytv/releases) | >= win10 |
|  MacOS   | ✅  |  ✅   | [GitHub Releases](https://github.com/tjsoftchip/zytv/releases) | >= macOS12 |
|  Linux   | ✅  |  ✅   | [GitHub Releases](https://github.com/tjsoftchip/zytv/releases) | |

<details>
<summary>展开查看安装问题</summary>

#### MacOS 安装后打开提示「文件已损坏」

```bash
sudo spctl --master-disable
sudo xattr -cr /Applications/zyfun.app
```

#### Linux Appimage运行失败

> Running as root without --no-sandbox is not supported

```bash
./zyfun.AppImage --no-sandbox
```

> dlopen()：error loading libfuse.so.2

```bash
sudo apt-get install libfuse2
```

> Exiting GPU process due to errors during initialization

```bash
xhost +
```

#### Linux deb包安装失败

> Package libnss3-1d is not installed

```bash
sudo apt-get install libnss3-1d
```

> Package libxss1 is not installed

```bash
sudo apt-get install libxss1
```

#### Linux rpm包安装失败

> Dependency check failed libXScrnSaver is needed

```bash
sudo yum install epel-release
sudo yum install libXScrnSaver
```

> Dependency check failed xdg-utils is needed

```bash
sudo yum install xdg-utils
```

</details>

## 🚀 运行模式

本项目支持三种运行模式，共用一套代码，通过环境变量和 URL 参数切换。

### 模式总览

| 模式 | 启动命令 | 用户访问方式 | 适用场景 |
|------|---------|------------|---------|
| 桌面模式（默认） | `pnpm dev` | Electron 窗口 | 本地日常使用、开发调试 |
| Server / Headless 模式 | `pnpm dev:server` | 浏览器访问 `http://server:9978/` | Ubuntu Server 部署、对外 Web 服务 |
| TV 模式 | `pnpm dev:tv` | HDMI 电视 + 遥控器 | 电视终端、无完整桌面环境 |

> 需要 Node ≥24.11.1 <24.16.0、pnpm 11.8.0（见 `package.json` `engines` 与 `packageManager`）。首次使用前务必 `cp .env.example .env`。

### 一、桌面模式（默认）

原有 Electron 桌面应用模式，代码路径完全不变。

```bash
pnpm install          # 首次安装依赖
pnpm dev              # 启动开发服务器，自动打开 Electron 窗口
```

- Fastify HTTP 服务监听 `http://127.0.0.1:9978`（端口由 `.env` 的 `VITE_API_PORT` 控制）。
- Electron 主窗口加载渲染层，前端通过 HTTP 调用后端 API。
- 系统级功能（托盘、菜单、全局快捷键、原生文件对话框）全部可用。

#### 生产构建

```bash
pnpm build            # typecheck + electron-vite build
pnpm build:win        # 构建 Windows 安装包
pnpm build:mac        # 构建 macOS（dmg/zip）
pnpm build:linux      # 构建 Linux（AppImage/deb/rpm）
```

#### 测试与质量检查

```bash
pnpm test             # vitest run --silent，多项目（main/renderer/shared/scripts）
pnpm lint             # eslint --max-warnings 0（零容忍）
pnpm stylelint        # 样式检查
pnpm typecheck        # tsgo + vue-tsc 类型检查
pnpm build:check      # lint + test（提交前必跑）
```

### 二、Server / Headless 模式

在无桌面环境的服务器上运行，对外提供 Web 服务。用户通过浏览器使用全部功能。

#### 开发

```bash
pnpm dev:server       # 等价于 ZYFUN_HEADLESS=true ELECTRON_DISABLE_SANDBOX=1 electron-vite dev
```

启动后：
- 跳过 `BrowserWindow` / 托盘 / 菜单创建。
- Fastify 监听 `0.0.0.0:9978`，对外可访问。
- 渲染产物通过 `@fastify/static` 托管在 `/`。

**dev 模式访问地址**：
- 渲染层（Vite dev server，实时 HMR）：`http://localhost:5173/`
- Fastify 静态托管（需已产出 `out/renderer`）：`http://localhost:9978/`

#### 启用 API 鉴权

```bash
ZYFUN_HEADLESS=true \
ZYFUN_API_TOKEN=your-secret-token \
pnpm dev:server
```

- 仅 `/api/*` 路由需要 Bearer token；静态资源（`/`、`/assets/`）、Swagger（`/docs`）不鉴权。
- 前端请求需在 header 带 `Authorization: Bearer your-secret-token`。

#### 生产构建与运行

```bash
pnpm build:server          # 等价于 ZYFUN_HEADLESS=true pnpm build
pnpm build:linux:server    # 构建 Linux 安装包（AppImage + deb，x64 + arm64）
pnpm build:linux:server:x64  # 仅 x64

# 运行构建产物
ZYFUN_HEADLESS=true \
ZYFUN_API_TOKEN=your-secret \
./zyfun
```

#### Docker 一键部署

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

# 查看日志 / 停止
docker logs -f zyfun
docker stop zyfun && docker rm zyfun
```

- 镜像基于 `node:24-bookworm-slim`，数据持久化在 `/var/lib/zyfun`，已内置 `ELECTRON_DISABLE_SANDBOX=1`。

#### Headless 模式功能降级说明

| 功能 | 状态 | 说明 |
|------|------|------|
| 影视/直播/解析/AI/历史/收藏 | ✅ 完整 | HTTP API + Web 前端 |
| AI 联网搜索 | ⚠️ 降级 | 用 `fetch` 替代 Chromium 渲染，JS 渲染类站点结果质量下降 |
| 网页嗅探 / CDP 截图 | ❌ 不可用 | 依赖 `BrowserWindow`，headless 模式返回 503 |
| 系统快捷键 / 托盘 / 菜单 | ❌ 不可用 | 无窗口，无意义 |
| 原生文件对话框 | ❌ 不可用 | Server 无桌面，改用 Web `<input type="file">` |
| 调用外部播放器 | ❌ 不可用 | 浏览器不能启动本地 exe |

### 三、TV 模式

在无完整桌面环境的 Ubuntu 系统上运行，接 HDMI 电视，用遥控器交互。

```bash
pnpm dev:tv          # 等价于 electron-vite dev -- --mode=tv
```

浏览器访问 `http://localhost:5173/?mode=tv`（Vite dev server 端口）即可看到 TV 界面。

**生产构建后通过参数启动**：

```bash
./zyfun --mode=tv
# 或通过环境变量
ZYFUN_TV_MODE=true ./zyfun
```

#### TV 模式判定逻辑

- URL 带 `?mode=tv` 参数或启动参数 `--mode=tv` / 环境变量 `ZYFUN_TV_MODE=true` 时，`isTvMode()` 返回 `true`。
- 路由表切换为 TV 路由表，加载 `tv-theme.less` 主题并安装遥控器键盘映射。
- 页面元素用 `v-focusable` 指令注册到焦点栈。

#### 遥控器键码映射

| 遥控器按键 | 键盘事件 | 语义动作 |
|-----------|---------|---------|
| 方向键 | `ArrowUp/Down/Left/Right` | 焦点上/下/左/右移 |
| OK / 确认 | `Enter` | 激活焦点元素（`el.click()`） |
| 返回 | `Escape` / `Backspace` | 触发 `tv:back` 事件，路由后退 |
| Android TV DPAD | `KEYCODE_DPAD_*` | 浏览器层面已转为 ArrowUp 等 |

#### TV 播放器控制

Player.vue 集成 ArtPlayer，焦点可控按钮：播放/暂停、快退/快进 10s、音量加减、静音、字幕切换；并支持**跳片头/跳片尾记录点**（切换选集自动跳过片头、到达片尾自动切下一集）、**播放源测速**与 **DLNA 投屏**。

#### Ubuntu Server 部署流程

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

## 📚 数据结构

> 请严格按照数据结构导入数据, 避免不必要的报错(如数据字段类型不匹配)

<details>
<summary>展开查看接口说明</summary>

```json
{
  "analyze": [
    {
      "id": "fddfb425-6fd9-0b39-459f-a21f69739a6e", // 数据唯一uuid标识(不可重复)
      "key": "51793af6-c923-5504-85db-0ef686624dec", // <3.4.0 启用> 业务唯一标识(不可重复)
      "name": "Parse", // 名称(展示用)
      "url": "https://xxx.top/?jx=", // <3.4.1 **弃用**> 解析源地址(仅兼容旧版本)
      "api": "https://xxx.top/?jx=", // <3.4.1 启用> 解析源地址(推荐使用)
      "type": 0, // 解析类型(<=3.4.0: 0=web,1=json | >=3.4.1: 1=web,2=json)
      "flag": [], // <3.4.1 启用> 解析线路/标签标识
      "headers": {}, // <3.4.0 启用> 请求头配置(预留字段)
      "script": "", // <3.4.1 启用> 执行脚本，仅 type=web 时生效
      "isActive": true, // 是否启用(true=启用,false=禁用)
      "createdAt": 1768310498000, // <3.4.1 启用> 创建时间戳(ms)
      "updatedAt": 1768310498000 // <3.4.1 启用> 更新时间戳(ms)
    }
  ],
  "iptv": [
    {
      "id": "fddfb425-6fd9-0b39-459f-a21f69739a6e", // 数据唯一uuidv标识(不可重复)
      "key": "51793af6-c923-5504-85db-0ef686624dec", // <3.4.0 启用> 业务唯一标识(不可重复)
      "name": "Iptv", // 名称(展示用)
      "url": "https://xxx.com/m3u/iptv.m3u", // <3.4.1 **弃用**> 直播源地址(仅兼容旧版本)
      "api": "https://xxx.com/m3u/iptv.m3u", // <3.4.1 启用> 直播源地址(推荐使用)
      "type": 1, // 解析类型(<=3.4.0: remote=远程,local=本地, manual=文本 | >=3.4.1: 1=远程,2=本地,3=文本)
      "epg": "https://epg.112114.eu.org/?ch={name}&date={date}", // 电子节目单地址[string]
      "logo": "https://epg.112114.eu.org/logo/{name}.png", // 台标地址[string] - 3.3.8启用该参数
      "headers": {}, // <3.4.0 启用> 请求头配置(预留字段)
      "isActive": true, // 是否启用(true=启用,false=禁用)
      "createdAt": 1768310498000, // <3.4.1 启用> 创建时间戳(ms)
      "updatedAt": 1768310498000 // <3.4.1 启用> 更新时间戳(ms)
    }
  ],
  "channel": [
    {
      "id": "fddfb425-6fd9-0b39-459f-a21f69739a6e", // 数据唯一uuidv4标识(不可重复)
      "name": "Channel", // 名称(展示用)
      "url": "https://xxx.com/m3u/iptv.m3u8", // <3.4.1 **弃用**> 播放地址(仅兼容旧版本)
      "api": "https://xxx.com/m3u/iptv.m3u8", // <3.4.1 启用> 播放地址(推荐使用)
      "logo": "https://xxx.com/logo/xxx.png", // <3.4.1 启用> 台标地址
      "playback": "", // <3.4.1 启用> 预留回播参数
      "headers": {}, // <3.4.7 启用> 请求头
      "group": "默认", // 分组
      "createdAt": 1768310498000, // <3.4.1 启用> 创建时间戳(ms)
      "updatedAt": 1768310498000 // <3.4.1 启用> 更新时间戳(ms)
    }
  ],
  "site": [
    {
      "id": "fddfb425-6fd9-0b39-459f-a21f69739a6e", // 数据唯一uuidv4标识(不可重复)
      "key": "51793af6-c923-5504-85db-0ef686624dec", // <3.4.0 启用> 业务唯一标识(不可重复)
      "name": "Film", // 名称(展示用)
      "api": "https://www.xxx.com/api.php/provide/vod/", // 接口地址
      "playUrl": "", // 配合解析去url地址
      "search": 0, // 是否支持搜索(<=3.4.0: 0= 关闭,1=聚合搜索,2=仅搜索 | >=3.4.1: true= 开启,false=关闭)
      "group": "切片", // 分组
      "type": 1, // 适配器类型(0=T0_XML,1=T1_JSON,6=T4_DRPYS,7=T3_DRPY,8=T4_CATVOD,9=T3_XBPQ,10=T3_XYQ,11=T3_APPYSV2,12=T3_PY,13=T3_ALIST)
      "ext": "", // 扩展参数
      "categories": "电视,影视", // 按顺序展示所配置的分类 不配置则默认展示所有分类[string]
      "isActive": true, // 是否启用(true=启用,false=禁用)
      "createdAt": 1768310498000, // <3.4.1 启用> 创建时间戳(ms)
      "updatedAt": 1768310498000 // <3.4.1 启用> 更新时间戳(ms)
    }
  ],
  "setting": [
    {
      "version": "3.3.2", // <3.2.2 启用> 当前版本(一定要根据实际填写,不然数据库执行会报错)
      "theme": "system", // 主题 (system=跟随系统,light=亮色,dark=暗色)
      "lang": "zh_CN", // <3.3.4 启用> 语言(system=跟随系统,zh_CN=简体中文,zh_TW=繁体中文,en_US=英文)
      "proxy": {
        "type": "system", // 代理类型(system=系统代理,custom=自定义代理,direct=直连)
        "url": "", // 代理地址(支持socks5/http/https协议)
        "bypass": "" // 忽略主机名
      }, // 代理设置
      "hot": "kylive", // 热搜(douban=豆瓣,enlightent=云合,komect=移动爱家,hisense=海信,kylive=酷云)
      "association": "douban", // 搜索联想(douban=豆瓣,hisense=海信,snm=喜粤TV)
      "site": {
        "searchMode": "site", // 全局搜索模式 site:本站 group:组内 all:全部
        "filterMode": false, // 影视搜索过滤关键词
      }, // 影视设置
      "live": {
        "ipMark": true, // IP类型
        "thumbnail": false, // 缩略图
        "delay": false, // 延迟测速
        "epg": "https://epg.112114.eu.org/?ch={name}&date={date}", // 电子节目单
        "logo": "https://epg.112114.eu.org/logo/{name}.png", // 台标
      }, // 直播设置
      "defaultSite": "51793af6-c923-5504-85db-0ef686624dec", // site 默认源标识
      "defaultIptv": "993841fe-5e91-5e5d-35d6-5be81822960b", // iptv 默认源标识
      "defaultAnalyze": "fddfb425-6fd9-0b39-459f-a21f69739a6e", // analyze 默认源标识
      "barrage": {
        "url": "", // 弹幕地址
        "id": "name", // 弹幕接口返回数据对应的id
        "key": "danmuku", // 弹幕接口返回数据对应的key
        "support": ["qq", "qiyi", "youku", "mgtv"], // 弹幕支持的线路
        "time": 0, // 返回数据对应的开始时间下标
        "type": 1, // 返回数据对应的位置下标
        "color": 2, // 返回数据对应的颜色下标
        "text": 4 // 返回数据对应的内容下标
      }, // 弹幕参数
      "player": {
        "type": "xgplayer", // 播放器(xgplayer=西瓜播放器,artplayer=艺术播放器,custom=调外部播放器)
        "external": "" // 调外部播放器(类型为custom启用)
      },
      "disclaimer": true, // 是否同意协议
      "bossKey": "Shift+Command+Z", // 老板键
      "sniffer": {
        "type": "cdp", // 嗅探模式(cdp=内置嗅探,custom=三方嗅探)
        "url": "" // 三方嗅探接口(类型为custom时启用)
      },
      "autoStart": false, // 是否开机自启动
      "hardwareAcceleration": true, // 是否启用硬件加速
      "ua": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/112.0.0.0 Safari/537.36", // User-Agent
      "dns": "", // DNS-over-HTTP
      "cloud": {
        "sync": false, // 自动同步
        "type": "webdav", // 备份类型(webdav=webdav同步盘, icloud=icloud云盘仅mac)
        "data": {
          "url": "https://dav.jianguoyun.com/dav/", // webdav同步盘地址
          "user": "", // webdav用户名
          "password": "" // webdav密码
        } // 仅类型为webdav启用
      },
      "aigc": {
        "type": "openai", // AI类型(仅支持openai)
        "server": "", // AI服务器地址
        "key": "", // API密钥
        "model": "gpt-3.5-turbo" // 模型名称
      }, // AI设置
      "timeout": 5000, // 全局请求超时(ms)
      "windowPosition": {
        "status": false, // 是否记录窗口位置
        "position_main": {
          "width": 1000,
          "height": 640
        }, // 记录主窗口位置
        "position_play": {
          "width": 875,
          "height": 550
        } // 记录播放窗口位置
      },
      "debug": false // 用于部分调试
    }
  ]
}
```

</details>

## 🗂️ T5 本地/局域网文件源（本地文件 / WebDAV / SMB）

> 与 Kodi 的「文件模式」对标：直接把本地硬盘、局域网共享（WebDAV/SMB）作为影视站点接入，
> 无需刮削即可浏览目录并直接播放；配合「媒体库」可对本地目录做刮削入库、海报墙展示。

### 站点类型

| 类型 | `type` 值 | 说明 |
|------|-----------|------|
| `T5_LOCAL` | `18` | 本地硬盘目录浏览，播放走主进程文件流代理（支持 Range 拖进度） |
| `T5_WEBDAV` | `19` | WebDAV 服务器（如 Alist、群晖 WebDAV），列目录/搜索/带鉴权播放 |
| `T5_SMB` | `20` | SMB 共享（家庭 NAS、Windows 共享），列目录/搜索/带鉴权播放 |

### 配置方式（设置 → 影视配置 → 添加）

#### T5[本地文件]（type=18）

`ext` 填 JSON，`roots` 为要暴露的本地目录绝对路径列表：

```json
{
  "roots": ["/home/user/Videos", "/mnt/nas/movies"],
  "showHidden": false,
  "showAll": false
}
```

- `showHidden`：是否显示隐藏文件/目录（默认 `false`）
- `showAll`：为 `true` 时显示所有文件（默认只显示视频文件 + 文件夹）

浏览器效果：站点首页展示各 root 目录，点击进入文件夹（面包屑导航），视频文件直接点击播放。

#### T5[WebDAV]（type=19）

`ext` 填 JSON：

```json
{
  "server": "http://192.168.1.100:5244/dav",
  "username": "admin",
  "password": "123456",
  "root": "/",
  "showAll": false
}
```

- `server`：WebDAV 服务器地址（Alist 填 `http://ip:5244/dav`，群晖填 `http://ip:5005` 等）
- `username` / `password`：WebDAV 账号（公开服务器可留空）
- `root`：起始目录（默认 `/`）
- 播放时主进程代理流式转发并透传 Basic 鉴权头，支持 Range 拖进度

#### T5[SMB]（type=20）

`ext` 填 JSON：

```json
{
  "server": "192.168.1.100",
  "share": "videos",
  "username": "nas",
  "password": "123456",
  "domain": "",
  "root": "\\",
  "showAll": false
}
```

- `server`：SMB 服务器 IP 或主机名（**不要**带 `\\` 前缀）
- `share`：共享名（如 `videos`、`media`）
- `username` / `password`：SMB 账号（guest 共享可留空）
- `domain`：域（可选，工作组环境留空）
- `root`：起始目录（默认 `\`，Windows 风格路径）
- 播放时主进程通过 SMB2 协议流式读取，支持 Range 拖进度

> 注意：T5 站点均建议使用 `search: true`；搜索按文件名递归匹配（SMB/WebDAV 受限深度为 4-5 层）。

### 📚 媒体库（刮削入库 + 海报墙）

导航栏新增「媒体库」页面，用于把本地/局域网目录扫描入库并刮削元数据：

1. 选择站点（仅列出 T5 类型站点）
2. 输入要扫描的目录路径（或点击输入框右侧文件夹图标选择）
3. 点击「扫描入库」：递归扫描视频文件 → 豆瓣（rexxar API，无需 key）匹配元数据（海报/简介/评分/导演/演员）→ 存入本地库
4. 扫描完成后以海报墙展示，点击海报直接播放（走对应 T5 站点的流代理）

接口：`POST /api/v1/film/media/scan`（扫描）、`GET /api/v1/film/media/page`（分页）、`DELETE /api/v1/film/media`（删除）。

数据表 `tbl_media`（media 表）存储刮削结果，`isScraped` 标记是否匹配成功。

## 🔧 环境变量参考

| 变量 | 默认值 | 作用 |
|------|-------|------|
| `ZYFUN_HEADLESS` | （未设置） | `true` 时启用 headless 模式，跳过窗口创建 |
| `ZYFUN_TV_MODE` | （未设置） | `true` 时启用 TV 模式（等价于 `--mode=tv` 启动参数） |
| `ZYFUN_API_TOKEN` | （未设置） | 配置后启用 Bearer token 鉴权，保护 `/api/*` |
| `ELECTRON_DISABLE_SANDBOX` | （未设置） | `1` 时禁用 SUID sandbox（headless/容器必须设置，否则 Ubuntu 上启动即 FATAL） |
| `VITE_API_PORT` | `9978` | Fastify HTTP 服务端口（来自 `.env`，缺失时监听随机端口） |
| `VITE_API_URL` | `http://127.0.0.1:9978` | 渲染层调用后端的 base URL |
| `VITE_API_URL_PREFIX` | `/api` | API 路由前缀 |
| `NODE_ENV` | `development` | `production` 时启用生产优化 |

> **必须存在 `.env` 文件**：`pnpm dev:server` / `pnpm build` 依赖 `.env` 中的 `VITE_API_PORT` / `VITE_API_URL`。首次使用前执行 `cp .env.example .env`（`.env` 已被 gitignore，不入库）。

## 🩺 故障排查

### SUID sandbox 启动即 FATAL 退出

Ubuntu 上 Electron 启动报 `The SUID sandbox helper binary was found, but is not configured correctly`：

- 原因：`chrome-sandbox` 需 root:root 所有 + 4755 权限，普通用户环境通常不满足。
- 解决：headless/Server 模式用 `pnpm dev:server`（已内置 `ELECTRON_DISABLE_SANDBOX=1`）；生产运行前设置 `ELECTRON_DISABLE_SANDBOX=1`。
- 如需保留 sandbox：`sudo chown root:root node_modules/electron/dist/chrome-sandbox && sudo chmod 4755 node_modules/electron/dist/chrome-sandbox`（注意 pnpm install 后权限会重置）。

### Fastify 监听随机端口而非 9978

- 原因：`.env` 缺失，`VITE_API_PORT` 为 undefined。
- 解决：`cp .env.example .env` 后重启。

### TV 模式焦点不工作

- 确认 URL 带 `?mode=tv`。
- 检查 `document.body.classList.contains('tv-mode')` 是否为 `true`。
- 确认元素是否有 `v-focusable` 指令。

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

## 🤝 参与贡献

以下是您可以做出贡献的一些方式：

- **贡献代码**：开发新功能或优化现有代码
- **修复错误**：提交您发现的任何错误的修复
- **维护问题**：帮助管理 GitHub 问题
- **产品设计**：参与设计讨论
- **编写文档**：改进用户手册和指南
- **社区参与**：加入讨论并帮助用户

提交代码请遵循 [Conventional Commits](docs/Conventional_Commits.md) 规范，提交前务必通过 `pnpm build:check`（lint + test）。

## 🙏 致谢

zytv 是在以下优秀开源项目的基础上发展而来的，由衷感谢它们的作者与社区：

- **[zyfun](https://github.com/Hiram-Wong/zyfun)**：本项目的前身与代码基础，其极简的影音管家设计与强大的 T1-T4 资源聚合能力是本项目最核心的资产。
- **[ZY-Player](https://github.com/Hunlongyu/ZY-Player)**：zyfun 的前身，奠定了跨平台影音播放工具的基本架构。
- 应用图标由 **@fourbeauty** 设计。
- 感谢所有为本项目及其前身贡献过代码、翻译、测试与建议的开发者。

本项目仅用于个人学习与交流，请遵守所在地法律法规，支持正版内容。

## License

[GPL-3.0](https://github.com/tjsoftchip/zytv/blob/main/LICENSE.txt)
